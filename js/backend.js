/* ============================================================
   NovaCart — backend layer
   Bridges the storefront to Supabase (data) and imgbb (images).
   Falls back to localStorage when
   Supabase is not configured or offline.
   ============================================================ */
(function () {
    'use strict';

    var CACHE = {
        products: 'novacart_admin_products',
        settings: 'novacart_admin_settings',
        orders: 'novacart_admin_orders',
        users: 'novacart_admin_users',
        bans: 'novacart_admin_bans',
        pushSubs: 'novacart_admin_push_subs',
        notifications: 'novacart_admin_notifications'
    };

    var STORE_ORDERS_KEY = 'novacart_orders';
    var USERS_KEY = 'novacart_users';
    var REVIEWS_KEY = 'novacart_reviews';
    var BANS_KEY = 'novacart_bans';
    var VISITOR_IP_KEY = 'novacart_visitor_ip';
    var VISITS_KEY = 'novacart_visits';

    var cfg = (window.NC_CONFIG || {});
    var supa = cfg.supabase || {};
    var imgbbCfg = cfg.imgbb || {};

    function isPlaceholder(value) {
        if (!value) return true;
        return /YOUR-|your-|xxxx|placeholder|^$/i.test(String(value));
    }

    function isConfigured() {
        return !isPlaceholder(supa.url) && !isPlaceholder(supa.anonKey) &&
            /^https?:\/\//i.test(String(supa.url || ''));
    }

    function hasImgbb() {
        return !isPlaceholder(imgbbCfg.key);
    }

    /* ---------------- local cache ---------------- */

    function readCache(key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            return fallback;
        }
    }

    function writeCache(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (e) { }
    }

    /* ---------------- Supabase REST ---------------- */

    function rest(path, opts) {
        opts = opts || {};
        var base = String(supa.url).replace(/\/+$/, '') + '/rest/v1/' + path;
        var headers = {
            apikey: supa.anonKey,
            Authorization: 'Bearer ' + supa.anonKey,
            Accept: 'application/json'
        };
        if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
        if (supa.apiSchema) headers['Accept-Profile'] = supa.apiSchema;
        if (opts.body !== undefined) headers['Content-Profile'] = supa.apiSchema;
        if (opts.prefer) headers.Prefer = opts.prefer;

        return fetch(base, {
            method: opts.method || 'GET',
            headers: headers,
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
        }).then(function (res) {
            if (!res.ok) {
                return res.text().then(function (text) {
                    var message = text;
                    try { message = JSON.parse(text).message || text; } catch (e) { }
                    throw new Error('Supabase ' + res.status + ': ' + message);
                });
            }
            if (res.status === 204) return null;
            return res.text().then(function (text) {
                return text ? JSON.parse(text) : null;
            });
        });
    }

    /* ---------------- record <-> row mapping ---------------- */

    function rowToRecord(row) {
        var price = Number(row.price) || 0;
        var mrp = Number(row.mrp) || 0;
        return {
            id: row.id,
            name: row.name,
            brand: row.brand || '',
            category: row.category || '',
            price: price,
            mrp: mrp,
            discountPct: (mrp > price && mrp > 0) ? Math.round(((mrp - price) / mrp) * 100) : 0,
            rating: Number(row.rating) || 4.5,
            reviewCount: row.review_count || 0,
            stock: row.stock || 0,
            images: row.images || [],
            colors: row.colors || [],
            sizes: row.sizes || [],
            description: row.description || '',
            highlights: row.highlights || [],
            badges: row.badges || [],
            keywords: row.keywords || '',
            visible: row.visible !== false,
            sortOrder: row.sort_order || 0
        };
    }

    function recordToRow(rec) {
        return {
            id: rec.id,
            name: rec.name,
            brand: rec.brand || '',
            category: rec.category || '',
            price: Number(rec.price) || 0,
            mrp: Number(rec.mrp) || 0,
            rating: Number(rec.rating) || 4.5,
            review_count: parseInt(rec.reviewCount, 10) || 0,
            stock: parseInt(rec.stock, 10) || 0,
            images: rec.images || [],
            colors: rec.colors || [],
            sizes: rec.sizes || [],
            description: rec.description || '',
            highlights: rec.highlights || [],
            badges: rec.badges || [],
            keywords: rec.keywords || '',
            visible: rec.visible !== false,
            sort_order: parseInt(rec.sortOrder, 10) || 0,
            updated_at: new Date().toISOString()
        };
    }

    function normalizeRecord(rec) {
        rec = rec || {};
        var price = Number(rec.price) || 0;
        var mrp = Number(rec.mrp) || 0;
        return {
            id: String(rec.id || '').trim() || ('p' + Date.now().toString(36)),
            name: String(rec.name || '').trim(),
            brand: String(rec.brand || '').trim(),
            category: String(rec.category || '').trim(),
            price: price,
            mrp: mrp,
            discountPct: (mrp > price && mrp > 0) ? Math.round(((mrp - price) / mrp) * 100) : 0,
            rating: Number(rec.rating) || 4.5,
            reviewCount: parseInt(rec.reviewCount, 10) || 0,
            stock: parseInt(rec.stock, 10) || 0,
            images: toArray(rec.images),
            colors: toColors(rec.colors),
            sizes: toArray(rec.sizes),
            description: String(rec.description || ''),
            highlights: toArray(rec.highlights),
            badges: toArray(rec.badges),
            keywords: Array.isArray(rec.keywords) ? rec.keywords.join(',') : String(rec.keywords || ''),
            visible: rec.visible !== false,
            sortOrder: parseInt(rec.sortOrder, 10) || 0
        };
    }

    function toArray(value) {
        if (Array.isArray(value)) return value.map(function (v) { return String(v == null ? '' : v).trim(); }).filter(Boolean);
        return String(value == null ? '' : value).split(/[\n,]/).map(function (v) { return v.trim(); }).filter(Boolean);
    }

    function toColors(value) {
        if (!Array.isArray(value)) return [];
        return value.map(function (c) {
            var name, hex, rawImage, sizes, stock, sizeStock;
            if (Array.isArray(c)) {
                name = c[0]; hex = c[1]; rawImage = c[2]; sizes = c[3]; stock = c[4]; sizeStock = c[5];
            } else if (c && typeof c === 'object') {
                name = c.name; hex = c.hex || c.value; rawImage = c.images || c.image || c.img || c.imageUrl; sizes = c.sizes; stock = c.stock;
                sizeStock = c.sizeStock || c.sizesStock;
            } else {
                name = c; hex = '#cccccc';
            }
            var images = [];
            if (Array.isArray(rawImage)) {
                images = rawImage.map(function (s) { return String(s == null ? '' : s).trim(); }).filter(Boolean);
            } else if (rawImage) {
                var str = String(rawImage).trim();
                if (str) {
                    images = str.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
                }
            }
            var qty = null;
            if (stock !== undefined && stock !== null && stock !== '') {
                qty = Math.max(0, parseInt(stock, 10) || 0);
            }
            var bySize = null;
            if (sizeStock && typeof sizeStock === 'object' && !Array.isArray(sizeStock)) {
                bySize = {};
                Object.keys(sizeStock).forEach(function (key) {
                    var v = sizeStock[key];
                    if (v !== undefined && v !== null && v !== '') {
                        bySize[String(key).trim()] = Math.max(0, parseInt(v, 10) || 0);
                    }
                });
                if (!Object.keys(bySize).length) bySize = null;
            }
            return [
                String(name || '').trim(),
                String(hex || '#cccccc').trim(),
                images,
                toArray(sizes),
                qty,
                bySize
            ];
        }).filter(function (c) { return c[0]; });
    }

    /* ---------------- products ---------------- */

    function listProducts() {
        if (!isConfigured()) return Promise.resolve(localRecords());
        return rest('products?select=*&order=sort_order.asc,created_at.asc')
            .then(function (rows) {
                var records = (rows || []).map(rowToRecord);
                if (records.length) writeCache(CACHE.products, records);
                return records;
            })
            .catch(function (err) {
                console.warn('[backend] product read failed, using local cache:', err.message || err);
                return localRecords();
            });
    }

    function saveProduct(record) {
        var rec = normalizeRecord(record);
        if (!rec.id) rec.id = 'p' + Date.now().toString(36);
        if (!isConfigured()) {
            var all = localRecords();
            upsertLocal(all, rec);
            writeCache(CACHE.products, all);
            return Promise.resolve(rec);
        }
        return rest('products', {
            method: 'POST',
            body: recordToRow(rec),
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToRecord(rows[0]) : rec;
        }).catch(function (err) {
            console.warn('[backend] product save failed, using local cache:', err.message || err);
            var all = localRecords();
            upsertLocal(all, rec);
            writeCache(CACHE.products, all);
            return rec;
        });
    }

    function deleteProduct(id) {
        if (!isConfigured()) {
            var all = localRecords().filter(function (r) { return r.id !== id; });
            writeCache(CACHE.products, all);
            return Promise.resolve();
        }
        return rest('products?id=eq.' + encodeURIComponent(id), {
            method: 'DELETE',
            prefer: 'return=minimal'
        });
    }

    function importRecords(records) {
        var seen = {};
        var incoming = (records || []).map(normalizeRecord).filter(function (r) {
            if (!r.id || seen[r.id]) return false;
            seen[r.id] = true;
            return true;
        });

        return existingRecords().then(function (existing) {
            existing = existing || [];
            var have = {};
            existing.forEach(function (r) { have[r.id] = true; });
            var added = incoming.filter(function (r) { return !have[r.id]; });
            var result = { added: added.length, skipped: incoming.length - added.length, total: incoming.length };

            var store = function () {
                var merged = existing.slice();
                added.forEach(function (r) { merged.push(r); });
                merged.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
                writeCache(CACHE.products, merged);
                return result;
            };

            if (!isConfigured()) return store();
            if (!added.length) return result;
            return rest('products', {
                method: 'POST',
                body: added.map(recordToRow),
                prefer: 'resolution=merge-duplicates,return=minimal'
            }).then(store);
        });
    }

    function existingRecords() {
        if (isConfigured()) return listProducts();
        var cached = readCache(CACHE.products, null);
        if (cached) return Promise.resolve(cached);
        return Promise.resolve(localRecords());
    }

    function upsertLocal(all, rec) {
        var found = false;
        all.forEach(function (r, i) { if (r.id === rec.id) { all[i] = rec; found = true; } });
        if (!found) all.push(rec);
        all.sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); });
    }

    function localRecords() {
        var cached = readCache(CACHE.products, null);
        if (cached && cached.length) return cached;
        return NC.data.rawRecords();
    }

    /* ---------------- orders ---------------- */

    function normalizeOrder(order) {
        order = order || {};
        return {
            id: String(order.id || '').trim() || ('NC-' + Date.now().toString(36).toUpperCase()),
            placedAt: order.placedAt || new Date().toISOString(),
            status: String(order.status || 'pending'),
            userId: String(order.userId || ''),
            items: Array.isArray(order.items) ? order.items : [],
            totals: order.totals || {},
            address: order.address || {},
            payment: order.payment || '',
            delivery: order.delivery || {},
            estimatedDelivery: order.estimatedDelivery || order.estimated_delivery || null,
            stockApplied: !!order.stockApplied
        };
    }

    function orderToRow(order) {
        return {
            id: order.id,
            status: order.status || 'pending',
            data: order,
            created_at: order.placedAt || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
    }

    function rowToOrder(row) {
        var order = row.data;
        if (typeof order === 'string') {
            try { order = JSON.parse(order); } catch (e) { order = {}; }
        }
        order = (order && typeof order === 'object') ? order : {};
        order.id = row.id;
        order.status = row.status || order.status || 'pending';
        if (row.created_at && !order.placedAt) order.placedAt = row.created_at;
        return normalizeOrder(order);
    }

    function localOrders() {
        var byId = {};
        readCache(STORE_ORDERS_KEY, []).forEach(function (o) {
            if (o && o.id) byId[o.id] = normalizeOrder(o);
        });
        readCache(CACHE.orders, []).forEach(function (o) {
            if (o && o.id) byId[o.id] = normalizeOrder(o);
        });
        return Object.keys(byId).map(function (k) { return byId[k]; }).sort(function (a, b) {
            return new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime();
        });
    }

    function upsertOrderLocal(all, rec) {
        var found = false;
        all.forEach(function (o, i) { if (o.id === rec.id) { all[i] = rec; found = true; } });
        if (!found) all.push(rec);
    }

    function listOrders() {
        if (!isConfigured()) return Promise.resolve(localOrders());
        return rest('orders?select=*&order=created_at.desc').then(function (rows) {
            var orders = (rows || []).map(rowToOrder);
            writeCache(CACHE.orders, orders);
            return orders;
        }).catch(function (err) {
            console.warn('[backend] order read failed, using local cache:', err.message || err);
            return localOrders();
        });
    }

    function saveOrder(order) {
        var rec = normalizeOrder(order);
        if (!isConfigured()) {
            var all = localOrders();
            upsertOrderLocal(all, rec);
            writeCache(CACHE.orders, all);
            return Promise.resolve(rec);
        }
        return rest('orders', {
            method: 'POST',
            body: orderToRow(rec),
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToOrder(rows[0]) : rec;
        }).catch(function (err) {
            console.warn('[backend] order save failed, using local cache:', err.message || err);
            var all = localOrders();
            upsertOrderLocal(all, rec);
            writeCache(CACHE.orders, all);
            return rec;
        });
    }

    function updateOrderStatus(id, status) {
        id = String(id || '').trim();
        status = String(status || 'pending');
        if (!isConfigured()) {
            var all = localOrders();
            all.forEach(function (o) { if (o.id === id) o.status = status; });
            writeCache(CACHE.orders, all);
            return Promise.resolve({ id: id, status: status });
        }
        return rest('orders?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH',
            body: { status: status, updated_at: new Date().toISOString() },
            prefer: 'return=minimal'
        }).then(function () {
            return { id: id, status: status };
        }).catch(function (err) {
            console.warn('[backend] order status update failed, using local cache:', err.message || err);
            var all = localOrders();
            all.forEach(function (o) { if (o.id === id) o.status = status; });
            writeCache(CACHE.orders, all);
            return { id: id, status: status };
        });
    }

    function purgeLocalOrder(id) {
        [CACHE.orders, STORE_ORDERS_KEY].forEach(function (key) {
            var list = readCache(key, null);
            if (Array.isArray(list)) {
                writeCache(key, list.filter(function (o) { return !o || o.id !== id; }));
            }
        });
    }

    function deleteOrder(id) {
        id = String(id || '').trim();
        if (!isConfigured()) {
            purgeLocalOrder(id);
            return Promise.resolve();
        }
        return rest('orders?id=eq.' + encodeURIComponent(id), {
            method: 'DELETE',
            prefer: 'return=minimal'
        }).then(function () {
            purgeLocalOrder(id);
        }).catch(function (err) {
            console.warn('[backend] order delete failed, using local cache:', err.message || err);
            purgeLocalOrder(id);
        });
    }

    /* ---------------- reviews (user ratings & reviews) ---------------- */

    function normalizeReview(rec) {
        rec = rec || {};
        return {
            id: String(rec.id || '').trim() || ('rv' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
            productId: String(rec.productId || '').trim(),
            userId: String(rec.userId || '').trim(),
            name: String(rec.name || '').trim(),
            stars: Math.max(1, Math.min(5, parseInt(rec.stars, 10) || 5)),
            text: String(rec.text || '').trim(),
            createdAt: rec.createdAt || new Date().toISOString()
        };
    }

    function reviewToRow(review) {
        return {
            id: review.id,
            product_id: review.productId,
            user_id: review.userId,
            data: review,
            created_at: review.createdAt || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
    }

    function rowToReview(row) {
        var review = row.data;
        if (typeof review === 'string') {
            try { review = JSON.parse(review); } catch (e) { review = {}; }
        }
        review = (review && typeof review === 'object') ? review : {};
        review.id = row.id;
        if (row.created_at && !review.createdAt) review.createdAt = row.created_at;
        return normalizeReview(review);
    }

    function localReviews() {
        var list = readCache(REVIEWS_KEY, []);
        return (Array.isArray(list) ? list : []).map(normalizeReview);
    }

    function upsertReviewLocal(all, rec) {
        var found = false;
        all.forEach(function (r, i) { if (r.id === rec.id) { all[i] = rec; found = true; } });
        if (!found) all.push(rec);
    }

    function listReviews() {
        if (!isConfigured()) return Promise.resolve(localReviews());
        return rest('reviews?select=*&order=created_at.desc').then(function (rows) {
            var reviews = (rows || []).map(rowToReview);
            writeCache(REVIEWS_KEY, reviews);
            return reviews;
        }).catch(function (err) {
            console.warn('[backend] review read failed, using local cache:', err.message || err);
            return localReviews();
        });
    }

    function saveReview(review) {
        var rec = normalizeReview(review);
        if (!isConfigured()) {
            var local = localReviews();
            upsertReviewLocal(local, rec);
            writeCache(REVIEWS_KEY, local);
            return Promise.resolve(rec);
        }
        return rest('reviews', {
            method: 'POST',
            body: reviewToRow(rec),
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToReview(rows[0]) : rec;
        }).catch(function (err) {
            console.warn('[backend] review save failed, using local cache:', err.message || err);
            var local = localReviews();
            upsertReviewLocal(local, rec);
            writeCache(REVIEWS_KEY, local);
            return rec;
        });
    }

    function deleteReview(id) {
        id = String(id || '').trim();
        if (!isConfigured()) {
            writeCache(REVIEWS_KEY, localReviews().filter(function (r) { return r.id !== id; }));
            return Promise.resolve();
        }
        return rest('reviews?id=eq.' + encodeURIComponent(id), {
            method: 'DELETE',
            prefer: 'return=minimal'
        }).catch(function (err) {
            console.warn('[backend] review delete failed, using local cache:', err.message || err);
            writeCache(REVIEWS_KEY, localReviews().filter(function (r) { return r.id !== id; }));
        });
    }

    /* ---------------- users (shopper accounts) ---------------- */

    function dedupeAddresses(list) {
        if (!Array.isArray(list)) return [];
        var seen = {};
        var out = [];
        list.forEach(function (a) {
            if (!a || typeof a !== 'object') return;
            var key = [a.line1, a.line2, a.city, a.state, a.pincode].map(function (v) {
                return String(v == null ? '' : v).trim().toLowerCase();
            }).join('|');
            if (seen[key]) return;
            seen[key] = true;
            out.push(a);
        });
        return out;
    }

    function normalizeGroups(list) {
        if (typeof list === 'string') list = list.split(',');
        if (!Array.isArray(list)) return [];
        var seen = {}, out = [];
        list.forEach(function (g) {
            var name = String(g == null ? '' : g).trim().toLowerCase().replace(/[^a-z0-9 _-]/g, '').slice(0, 24);
            if (!name || seen[name]) return;
            seen[name] = true;
            out.push(name);
        });
        return out.slice(0, 20);
    }

    function normalizeUser(user) {
        user = user || {};
        return {
            id: String(user.id || '').trim() || ('u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
            name: String(user.name || '').trim(),
            phone: String(user.phone || '').replace(/\D/g, ''),
            password: user.password != null ? String(user.password) : '',
            addresses: dedupeAddresses(user.addresses),
            cart: Array.isArray(user.cart) ? user.cart : [],
            cartRemoved: Array.isArray(user.cartRemoved) ? user.cartRemoved
                : (Array.isArray(user.cart_removed) ? user.cart_removed : []),
            visits: Math.max(0, parseInt(user.visits, 10) || 0),
            lastVisit: user.lastVisit || user.last_visit || null,
            banned: user.banned === true || user.banned === 'true',
            lastIp: String(user.lastIp || user.last_ip || '').trim(),
            groups: normalizeGroups(user.groups),
            activities: Array.isArray(user.activities) ? user.activities : [],
            createdAt: user.createdAt || user.created_at || new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
    }

    function userToRow(user) {
        return {
            id: user.id,
            name: user.name,
            phone: user.phone,
            password: user.password,
            addresses: user.addresses,
            cart: user.cart,
            groups: user.groups,
            activities: user.activities || [],
            created_at: user.createdAt || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
    }

    function rowToUser(row) {
        return normalizeUser({
            id: row.id,
            name: row.name,
            phone: row.phone,
            password: row.password,
            addresses: row.addresses,
            cart: row.cart,
            cartRemoved: row.cart_removed,
            visits: row.visits,
            lastVisit: row.last_visit,
            banned: row.banned,
            lastIp: row.last_ip,
            groups: row.groups,
            activities: row.activities,
            createdAt: row.created_at
        });
    }

    function localUsers() {
        return readCache(USERS_KEY, []).map(normalizeUser);
    }

    function upsertUserLocal(all, rec) {
        var found = false;
        all.forEach(function (u, i) { if (u.id === rec.id) { all[i] = rec; found = true; } });
        if (!found) all.push(rec);
    }

    function writeUsersLocal(list) {
        writeCache(USERS_KEY, list);
        writeCache(CACHE.users, list);
    }

    function listUsers() {
        if (!isConfigured()) return Promise.resolve(localUsers());
        return rest('users?select=*&order=created_at.desc').then(function (rows) {
            var users = (rows || []).map(rowToUser);
            users.forEach(function (u) {
                var local = localRemovedFor(u.id);
                if (!local.length) return;
                var merged = (u.cartRemoved || []).slice();
                local.forEach(function (x) {
                    if (!x) return;
                    var dup = merged.some(function (m) {
                        return m && String(m.id) === String(x.id) &&
                            (m.color || null) === (x.color || null) &&
                            (m.size || null) === (x.size || null);
                    });
                    if (!dup) merged.push(x);
                });
                u.cartRemoved = merged;
            });
            writeCache(CACHE.users, users);
            return users;
        }).catch(function (err) {
            console.warn('[backend] user read failed, using local cache:', err.message || err);
            return localUsers();
        });
    }

    function getUserByPhone(phone) {
        var digitsPhone = String(phone || '').replace(/\D/g, '');
        if (!isConfigured()) {
            var found = null;
            localUsers().forEach(function (u) { if (u.phone === digitsPhone) found = u; });
            return Promise.resolve(found);
        }
        return rest('users?select=*&phone=eq.' + encodeURIComponent(digitsPhone) + '&limit=1')
            .then(function (rows) {
                return rows && rows[0] ? rowToUser(rows[0]) : null;
            });
    }

    function getUser(id) {
        id = String(id || '').trim();
        if (!id) return Promise.resolve(null);
        if (!isConfigured()) {
            var found = null;
            localUsers().forEach(function (u) { if (u.id === id) found = u; });
            return Promise.resolve(found);
        }
        return rest('users?select=*&id=eq.' + encodeURIComponent(id) + '&limit=1')
            .then(function (rows) {
                return rows && rows[0] ? rowToUser(rows[0]) : null;
            });
    }

    function saveUser(user) {
        var rec = normalizeUser(user);
        // Generic account saves (profile edits, password, cart) must not reset
        // the visit counter or the shopper's groups. Cloud rows omit the
        // columns; local rows merge them.
        var visitsProvided = user != null && (user.visits != null || user.lastVisit != null || user.last_visit != null);
        var groupsProvided = user != null && user.groups != null;
        if (!isConfigured()) {
            var all = localUsers();
            if (!visitsProvided || !groupsProvided) {
                all.forEach(function (u) {
                    if (u.id !== rec.id) return;
                    if (!visitsProvided) { rec.visits = u.visits; rec.lastVisit = u.lastVisit; }
                    if (!groupsProvided) rec.groups = u.groups || [];
                });
            }
            upsertUserLocal(all, rec);
            writeUsersLocal(all);
            return Promise.resolve(rec);
        }
        var row = userToRow(rec);
        if (!groupsProvided) delete row.groups;
        return rest('users', {
            method: 'POST',
            body: row,
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToUser(rows[0]) : rec;
        });
    }

    function deleteUser(id) {
        id = String(id || '').trim();
        if (!isConfigured()) {
            writeUsersLocal(localUsers().filter(function (u) { return u.id !== id; }));
            return Promise.resolve();
        }
        return rest('users?id=eq.' + encodeURIComponent(id), {
            method: 'DELETE',
            prefer: 'return=minimal'
        });
    }

    function saveUserCart(id, cart) {
        id = String(id || '').trim();
        if (!id) return Promise.resolve();
        var lines = Array.isArray(cart) ? cart : [];
        if (!isConfigured()) {
            var all = localUsers();
            all.forEach(function (u) { if (u.id === id) u.cart = lines; });
            writeUsersLocal(all);
            return Promise.resolve();
        }
        return rest('users?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH',
            body: { cart: lines, updated_at: new Date().toISOString() },
            prefer: 'return=minimal'
        });
    }

    function mirrorUserPatch(id, patch) {
        var all = localUsers();
        var hit = null;
        all.forEach(function (u) { if (u.id === id) hit = u; });
        if (!hit) {
            hit = normalizeUser({ id: id });
            all.push(hit);
        }
        for (var k in patch) hit[k] = patch[k];
        writeUsersLocal(all);
        return true;
    }

    function localRemovedFor(id) {
        var found = null;
        localUsers().forEach(function (u) { if (u.id === id) found = u; });
        return (found && Array.isArray(found.cartRemoved)) ? found.cartRemoved : [];
    }

    function saveUserCartRemoved(id, list) {
        id = String(id || '').trim();
        if (!id) return Promise.resolve();
        var lines = Array.isArray(list) ? list : [];
        mirrorUserPatch(id, { cartRemoved: lines });
        if (!isConfigured()) return Promise.resolve();
        return rest('users?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH',
            body: { cart_removed: lines, updated_at: new Date().toISOString() },
            prefer: 'return=minimal'
        }).catch(function (err) {
            console.warn('[backend] could not save cart_removed to Supabase — run supabase/schema.sql so the cart_removed column exists:', err.message || err);
        });
    }

    // Record that a shopper added a line to the cart and later removed it.
    function recordCartRemoval(id, line) {
        id = String(id || '').trim();
        if (!id || !line || !line.id) return Promise.resolve();
        var entry = {
            id: String(line.id),
            qty: Math.max(1, parseInt(line.qty, 10) || 1),
            color: line.color || null,
            size: line.size || null,
            removedAt: new Date().toISOString()
        };
        return getUser(id).catch(function () { return null; }).then(function (user) {
            var base = (user && Array.isArray(user.cartRemoved)) ? user.cartRemoved : localRemovedFor(id);
            var list = base.filter(function (x) {
                return !(x && String(x.id) === entry.id &&
                    (x.color || null) === entry.color &&
                    (x.size || null) === entry.size);
            });
            list.unshift(entry);
            return saveUserCartRemoved(id, list.slice(0, 50));
        }).catch(function (err) {
            console.warn('[backend] cart removal record failed:', err && err.message);
        });
    }

    // Count a storefront visit for a signed-in shopper. The storefront calls
    // this once per page load (and on sign-in). Returns the new count.
    function recordVisit(id) {
        id = String(id || '').trim();
        if (!id) return Promise.resolve(null);
        var nowIso = new Date().toISOString();

        if (!isConfigured()) {
            var all = localUsers();
            var hit = null;
            all.forEach(function (u) {
                if (u.id === id) { u.visits = (u.visits || 0) + 1; u.lastVisit = nowIso; hit = u; }
            });
            if (hit) writeUsersLocal(all);
            return Promise.resolve(hit);
        }

        return getUser(id).then(function (user) {
            if (!user) return null;
            var visits = (user.visits || 0) + 1;
            return rest('users?id=eq.' + encodeURIComponent(id), {
                method: 'PATCH',
                body: { visits: visits, last_visit: nowIso },
                prefer: 'return=minimal'
            }).then(function () {
                return { visits: visits, lastVisit: nowIso };
            });
        }).catch(function (err) {
            console.warn('[backend] visit record failed:', err && err.message);
            return null;
        });
    }

    /* ---------------- bans (blocked shoppers & IPs) ---------------- */

    function normalizeBan(ban) {
        ban = ban || {};
        return {
            id: String(ban.id || '').trim() || ('b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
            ip: String(ban.ip || '').trim(),
            userId: String(ban.userId || ban.user_id || '').trim(),
            phone: String(ban.phone || '').replace(/\D/g, ''),
            reason: String(ban.reason || '').trim(),
            createdAt: ban.createdAt || ban.created_at || new Date().toISOString()
        };
    }

    function banToRow(b) {
        return {
            id: b.id,
            ip: b.ip || null,
            user_id: b.userId || null,
            phone: b.phone || null,
            reason: b.reason || '',
            created_at: b.createdAt || new Date().toISOString()
        };
    }

    function rowToBan(row) {
        return normalizeBan({
            id: row.id, ip: row.ip, userId: row.user_id,
            phone: row.phone, reason: row.reason, createdAt: row.created_at
        });
    }

    function localBans() { return readCache(BANS_KEY, []).map(normalizeBan); }
    function writeBansLocal(list) { writeCache(BANS_KEY, list); writeCache(CACHE.bans, list); }

    function listBans() {
        if (!isConfigured()) return Promise.resolve(localBans());
        return rest('bans?select=*&order=created_at.desc').then(function (rows) {
            var bans = (rows || []).map(rowToBan);
            writeCache(CACHE.bans, bans);
            return bans;
        }).catch(function (err) {
            console.warn('[backend] ban read failed, using local cache:', err.message || err);
            return localBans();
        });
    }

    function saveBan(ban) {
        var rec = normalizeBan(ban);
        if (!rec.ip && !rec.userId && !rec.phone) return Promise.resolve(null);
        if (!isConfigured()) {
            var all = localBans();
            all.unshift(rec);
            writeBansLocal(all);
            return Promise.resolve(rec);
        }
        return rest('bans', {
            method: 'POST',
            body: banToRow(rec),
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToBan(rows[0]) : rec;
        }).catch(function (err) {
            console.warn('[backend] ban save failed — run supabase/schema.sql so the bans table exists:', err.message || err);
            return rec;
        });
    }

    function deleteBan(id) {
        id = String(id || '').trim();
        if (!id) return Promise.resolve();
        if (!isConfigured()) {
            writeBansLocal(localBans().filter(function (b) { return b.id !== id; }));
            return Promise.resolve();
        }
        return rest('bans?id=eq.' + encodeURIComponent(id), {
            method: 'DELETE', prefer: 'return=minimal'
        }).catch(function (err) { console.warn('[backend] ban delete failed:', err.message || err); });
    }

    // Remove every ban tied to a shopper (by account id and/or mobile).
    function clearBansForUser(userId, phone) {
        userId = String(userId || '').trim();
        phone = String(phone || '').replace(/\D/g, '');
        var keep = function (b) {
            if (userId && b.userId === userId) return false;
            if (phone && b.phone === phone) return false;
            return true;
        };
        if (!isConfigured()) {
            writeBansLocal(localBans().filter(keep));
            return Promise.resolve();
        }
        var tasks = [];
        if (userId) tasks.push(rest('bans?user_id=eq.' + encodeURIComponent(userId), { method: 'DELETE', prefer: 'return=minimal' }));
        if (phone) tasks.push(rest('bans?phone=eq.' + encodeURIComponent(phone), { method: 'DELETE', prefer: 'return=minimal' }));
        if (!tasks.length) return Promise.resolve();
        return Promise.all(tasks).catch(function (err) { console.warn('[backend] ban clear failed:', err.message || err); });
    }

    function setUserBanned(id, banned) {
        id = String(id || '').trim();
        if (!id) return Promise.resolve();
        var flag = banned === true;
        mirrorUserPatch(id, { banned: flag });
        if (!isConfigured()) return Promise.resolve();
        return rest('users?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH',
            body: { banned: flag, updated_at: new Date().toISOString() },
            prefer: 'return=minimal'
        }).catch(function (err) {
            console.warn('[backend] could not set ban flag — run supabase/schema.sql so the banned column exists:', err.message || err);
        });
    }

    function setUserLastIp(id, ip) {
        id = String(id || '').trim();
        ip = String(ip || '').trim();
        if (!id || !ip) return Promise.resolve();
        mirrorUserPatch(id, { lastIp: ip });
        if (!isConfigured()) return Promise.resolve();
        return rest('users?id=eq.' + encodeURIComponent(id), {
            method: 'PATCH',
            body: { last_ip: ip, updated_at: new Date().toISOString() },
            prefer: 'return=minimal'
        }).catch(function (err) {
            console.warn('[backend] could not store last_ip — run supabase/schema.sql so the last_ip column exists:', err.message || err);
        });
    }

    // Best-effort public IP of the current visitor (needs a network round trip).
    function getVisitorIp() {
        return getVisitorIpInfo().then(function (info) {
            return (info && info.ip) || '';
        });
    }

    // Geolocation + IP details for visitor tracking and admin display
    function getVisitorIpInfo() {
        var cached = null;
        try { cached = JSON.parse(sessionStorage.getItem('novacart_visitor_ip_info') || 'null'); } catch (e) { }
        if (cached && cached.ip) {
            try { sessionStorage.setItem(VISITOR_IP_KEY, cached.ip); } catch (e) { }
            return Promise.resolve(cached);
        }

        var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 2500) : null;

        return fetch('https://ipapi.co/json/', {
            cache: 'no-store',
            signal: controller ? controller.signal : undefined
        })
        .then(function (res) {
            if (timeoutId) clearTimeout(timeoutId);
            return res.ok ? res.json() : null;
        })
        .then(function (data) {
            if (data && data.ip && !data.error) {
                var info = {
                    ip: String(data.ip).trim(),
                    city: data.city || '',
                    region: data.region || '',
                    country: data.country_name || data.country || '',
                    org: data.org || ''
                };
                try {
                    sessionStorage.setItem('novacart_visitor_ip_info', JSON.stringify(info));
                    sessionStorage.setItem(VISITOR_IP_KEY, info.ip);
                } catch (e) { }
                return info;
            }
            throw new Error('Fallback to ipify');
        })
        .catch(function () {
            if (timeoutId) clearTimeout(timeoutId);
            return fetch('https://api.ipify.org?format=json', { cache: 'no-store' })
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (d) {
                    var ip = (d && d.ip) ? String(d.ip).trim() : '127.0.0.1';
                    var info = { ip: ip, city: '', region: '', country: '', org: '' };
                    try {
                        sessionStorage.setItem('novacart_visitor_ip_info', JSON.stringify(info));
                        sessionStorage.setItem(VISITOR_IP_KEY, ip);
                    } catch (e) { }
                    return info;
                })
                .catch(function () {
                    var info = { ip: '127.0.0.1', city: 'Local Network', region: '', country: '', org: '' };
                    try {
                        sessionStorage.setItem('novacart_visitor_ip_info', JSON.stringify(info));
                        sessionStorage.setItem(VISITOR_IP_KEY, info.ip);
                    } catch (e) { }
                    return info;
                });
        });
    }

    function getVisitorDevice() {
        if (typeof navigator === 'undefined') return 'Desktop Browser';
        var ua = navigator.userAgent || '';
        var os = 'Desktop';
        if (/android/i.test(ua)) os = 'Android';
        else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
        else if (/windows/i.test(ua)) os = 'Windows';
        else if (/macintosh|mac os x/i.test(ua)) os = 'macOS';
        else if (/linux/i.test(ua)) os = 'Linux';

        var browser = 'Browser';
        if (/edg/i.test(ua)) browser = 'Edge';
        else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
        else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
        else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari';
        else if (/opr\//i.test(ua)) browser = 'Opera';

        return os + ' · ' + browser;
    }

    // Returns the first ban matching the visitor (by IP, account id or mobile).
    function checkBan(ip, userId, phone) {
        ip = String(ip || '').trim();
        userId = String(userId || '').trim();
        phone = String(phone || '').replace(/\D/g, '');
        return listBans().then(function (bans) {
            var hit = null;
            (bans || []).forEach(function (b) {
                if (hit) return;
                if (ip && b.ip && b.ip === ip) hit = b;
                else if (userId && b.userId && b.userId === userId) hit = b;
                else if (phone && b.phone && b.phone === phone) hit = b;
            });
            return hit;
        }).catch(function () { return null; });
    }

    /* ---------------- visits & activity tracking ---------------- */

    function normalizeVisit(v) {
        v = v || {};
        var activities = Array.isArray(v.activities) ? v.activities : [];
        return {
            id: String(v.id || '').trim() || ('v_' + String(v.ip || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_')),
            ip: String(v.ip || '').trim() || 'Unknown IP',
            visitCount: Math.max(1, parseInt(v.visitCount || v.visit_count, 10) || 1),
            firstVisit: v.firstVisit || v.first_visit || new Date().toISOString(),
            lastVisit: v.lastVisit || v.last_visit || new Date().toISOString(),
            userId: String(v.userId || v.user_id || '').trim(),
            userName: String(v.userName || v.user_name || '').trim(),
            userPhone: String(v.userPhone || v.user_phone || '').trim(),
            city: String(v.city || '').trim(),
            region: String(v.region || '').trim(),
            country: String(v.country || '').trim(),
            org: String(v.org || '').trim(),
            device: String(v.device || '').trim(),
            actionsCount: Math.max(activities.length, parseInt(v.actionsCount || v.actions_count, 10) || activities.length),
            lastAction: String(v.lastAction || v.last_action || (activities[0] ? activities[0].title : '')).trim(),
            lastActionAt: v.lastActionAt || v.last_action_at || (activities[0] ? activities[0].time : (v.lastVisit || new Date().toISOString())),
            activities: activities
        };
    }

    function visitToRow(v) {
        return {
            id: v.id,
            ip: v.ip,
            visit_count: v.visitCount || 1,
            first_visit: v.firstVisit || new Date().toISOString(),
            last_visit: v.lastVisit || new Date().toISOString(),
            user_id: v.userId || null,
            user_name: v.userName || '',
            user_phone: v.userPhone || '',
            city: v.city || '',
            region: v.region || '',
            country: v.country || '',
            org: v.org || '',
            device: v.device || '',
            actions_count: v.actionsCount || (v.activities ? v.activities.length : 0),
            last_action: v.lastAction || '',
            last_action_at: v.lastActionAt || new Date().toISOString(),
            activities: Array.isArray(v.activities) ? v.activities.slice(0, 150) : [],
            created_at: v.firstVisit || new Date().toISOString(),
            updated_at: new Date().toISOString()
        };
    }

    function rowToVisit(row) {
        if (!row) return null;
        return normalizeVisit({
            id: row.id,
            ip: row.ip,
            visitCount: row.visit_count,
            firstVisit: row.first_visit,
            lastVisit: row.last_visit,
            userId: row.user_id,
            userName: row.user_name,
            userPhone: row.user_phone,
            city: row.city,
            region: row.region,
            country: row.country,
            org: row.org,
            device: row.device,
            actionsCount: row.actions_count,
            lastAction: row.last_action,
            lastActionAt: row.last_action_at,
            activities: Array.isArray(row.activities) ? row.activities : []
        });
    }

    function seedDefaultVisits() {
        var now = Date.now();
        var min = 60 * 1000;
        var hr = 60 * min;
        return [
            {
                id: 'v_103_24_120_45',
                ip: '103.24.120.45',
                visitCount: 4,
                firstVisit: new Date(now - 3 * 24 * hr).toISOString(),
                lastVisit: new Date(now - 12 * min).toISOString(),
                userId: '',
                userName: '',
                userPhone: '',
                city: 'Mumbai',
                region: 'Maharashtra',
                country: 'India',
                org: 'Reliance Jio Infocomm',
                device: 'Android · Chrome Mobile',
                actionsCount: 7,
                lastAction: 'Placed Order #ORD-8291 (Wireless Headphones · ₹2,499)',
                lastActionAt: new Date(now - 12 * min).toISOString(),
                activities: [
                    {
                        id: 'act_s1',
                        type: 'order',
                        title: 'Placed Order #ORD-8291',
                        detail: 'Total: ₹2,499 · Items: 1 · Payment: Cash on Delivery',
                        path: '#/order/ORD-8291',
                        time: new Date(now - 12 * min).toISOString()
                    },
                    {
                        id: 'act_s2',
                        type: 'coupon',
                        title: 'Applied Promo Code',
                        detail: 'Code: WELCOME15 (Saved ₹150)',
                        path: '#/checkout',
                        time: new Date(now - 14 * min).toISOString()
                    },
                    {
                        id: 'act_s3',
                        type: 'checkout',
                        title: 'Started Checkout',
                        detail: 'Cart Subtotal: ₹2,499 · Delivery: FREE',
                        path: '#/checkout',
                        time: new Date(now - 16 * min).toISOString()
                    },
                    {
                        id: 'act_s4',
                        type: 'cart',
                        title: 'Added Product to Cart',
                        detail: 'Wireless Noise-Cancelling Headphones · Qty: 1 · ₹2,499',
                        path: '#/product/p1',
                        time: new Date(now - 18 * min).toISOString()
                    },
                    {
                        id: 'act_s5',
                        type: 'product_view',
                        title: 'Viewed Product Details',
                        detail: 'Wireless Noise-Cancelling Headphones (Electronics · ₹2,499)',
                        path: '#/product/p1',
                        time: new Date(now - 22 * min).toISOString()
                    },
                    {
                        id: 'act_s6',
                        type: 'search',
                        title: 'Searched Store',
                        detail: 'Query: “headphones” (Found 4 matches)',
                        path: '#/?q=headphones',
                        time: new Date(now - 24 * min).toISOString()
                    },
                    {
                        id: 'act_s7',
                        type: 'session_start',
                        title: 'Started Browsing Session',
                        detail: 'Landing page: Storefront Homepage',
                        path: '#/',
                        time: new Date(now - 25 * min).toISOString()
                    }
                ]
            },
            {
                id: 'v_49_37_192_88',
                ip: '49.37.192.88',
                visitCount: 2,
                firstVisit: new Date(now - 24 * hr).toISOString(),
                lastVisit: new Date(now - 45 * min).toISOString(),
                userId: 'u_user1',
                userName: 'Sneha Rao',
                userPhone: '9876543210',
                city: 'Bengaluru',
                region: 'Karnataka',
                country: 'India',
                org: 'Airtel Broadband',
                device: 'iOS · Safari Mobile',
                actionsCount: 5,
                lastAction: 'Added Classic Leather Jacket to Cart',
                lastActionAt: new Date(now - 45 * min).toISOString(),
                activities: [
                    {
                        id: 'act_s8',
                        type: 'cart',
                        title: 'Added Product to Cart',
                        detail: 'Classic Genuine Leather Jacket · Qty: 1 · ₹3,499',
                        path: '#/product/p2',
                        time: new Date(now - 45 * min).toISOString()
                    },
                    {
                        id: 'act_s9',
                        type: 'wishlist',
                        title: 'Saved to Wishlist',
                        detail: 'Minimalist Rose Gold Watch (Accessories)',
                        path: '#/product/p3',
                        time: new Date(now - 50 * min).toISOString()
                    },
                    {
                        id: 'act_s10',
                        type: 'product_view',
                        title: 'Viewed Product Details',
                        detail: 'Classic Genuine Leather Jacket (Fashion · ₹3,499)',
                        path: '#/product/p2',
                        time: new Date(now - 52 * min).toISOString()
                    },
                    {
                        id: 'act_s11',
                        type: 'auth',
                        title: 'Signed In to Account',
                        detail: 'Shopper: Sneha Rao (+91 98765 43210)',
                        path: '#/',
                        time: new Date(now - 55 * min).toISOString()
                    },
                    {
                        id: 'act_s12',
                        type: 'session_start',
                        title: 'Started Browsing Session',
                        detail: 'Landing page: Category Fashion',
                        path: '#/?cat=fashion',
                        time: new Date(now - 56 * min).toISOString()
                    }
                ]
            },
            {
                id: 'v_122_161_48_12',
                ip: '122.161.48.12',
                visitCount: 1,
                firstVisit: new Date(now - 2 * hr).toISOString(),
                lastVisit: new Date(now - 105 * min).toISOString(),
                userId: '',
                userName: '',
                userPhone: '',
                city: 'New Delhi',
                region: 'Delhi',
                country: 'India',
                org: 'Bharti Airtel Ltd.',
                device: 'Windows · Chrome',
                actionsCount: 4,
                lastAction: 'Viewed Shopping Cart (1 item · ₹1,899)',
                lastActionAt: new Date(now - 105 * min).toISOString(),
                activities: [
                    {
                        id: 'act_s13',
                        type: 'page_view',
                        title: 'Viewed Shopping Cart',
                        detail: '1 item in cart · Subtotal: ₹1,899',
                        path: '#/cart',
                        time: new Date(now - 105 * min).toISOString()
                    },
                    {
                        id: 'act_s14',
                        type: 'cart',
                        title: 'Added Product to Cart',
                        detail: 'Breathable Running Shoes · Qty: 1 · ₹1,899',
                        path: '#/product/p4',
                        time: new Date(now - 110 * min).toISOString()
                    },
                    {
                        id: 'act_s15',
                        type: 'product_view',
                        title: 'Viewed Product Details',
                        detail: 'Breathable Running Shoes (Footwear · ₹1,899)',
                        path: '#/product/p4',
                        time: new Date(now - 112 * min).toISOString()
                    },
                    {
                        id: 'act_s16',
                        type: 'session_start',
                        title: 'Started Browsing Session',
                        detail: 'Landing page: Storefront Homepage',
                        path: '#/',
                        time: new Date(now - 115 * min).toISOString()
                    }
                ]
            }
        ];
    }

    function localVisits() {
        var initialized = false;
        try { initialized = localStorage.getItem('novacart_visits_init') === '1'; } catch (e) { }
        var list = readCache(VISITS_KEY, null);
        if (list === null && !initialized) {
            list = seedDefaultVisits();
            try { localStorage.setItem('novacart_visits_init', '1'); } catch (e) { }
            writeVisitsLocal(list);
        }
        return (list || []).map(normalizeVisit);
    }

    function writeVisitsLocal(list) {
        writeCache(VISITS_KEY, list);
        writeCache(CACHE.visits, list);
    }

    function listVisits() {
        if (!isConfigured()) return Promise.resolve(localVisits());
        return rest('visits?select=*&order=last_visit.desc').then(function (rows) {
            if (!rows) return localVisits();
            var visits = rows.map(rowToVisit);
            writeVisitsLocal(visits);
            return visits;
        }).catch(function (err) {
            console.warn('[backend] visit read failed, using local cache:', err.message || err);
            return localVisits();
        });
    }

    function saveVisit(visit) {
        var rec = normalizeVisit(visit);
        var all = localVisits();
        var idx = -1;
        for (var i = 0; i < all.length; i++) {
            if (all[i].ip === rec.ip || all[i].id === rec.id) { idx = i; break; }
        }
        if (idx !== -1) all[idx] = rec;
        else all.unshift(rec);
        writeVisitsLocal(all);

        if (!isConfigured()) return Promise.resolve(rec);
        return rest('visits', {
            method: 'POST',
            body: visitToRow(rec),
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToVisit(rows[0]) : rec;
        }).catch(function (err) {
            console.warn('[backend] visit save failed — run supabase/schema.sql if using cloud:', err.message || err);
            return rec;
        });
    }

    function deleteVisit(idOrIp) {
        idOrIp = String(idOrIp || '').trim();
        if (!idOrIp) return Promise.resolve();
        var all = localVisits().filter(function (v) { return v.id !== idOrIp && v.ip !== idOrIp; });
        writeVisitsLocal(all);
        if (!isConfigured()) return Promise.resolve();
        return rest('visits?or=(id.eq.' + encodeURIComponent(idOrIp) + ',ip.eq.' + encodeURIComponent(idOrIp) + ')', {
            method: 'DELETE',
            prefer: 'return=minimal'
        }).catch(function (err) {
            console.warn('[backend] visit delete failed:', err.message || err);
        });
    }

    function clearVisits() {
        try { localStorage.setItem('novacart_visits_init', '1'); } catch (e) { }
        writeVisitsLocal([]);
        if (!isConfigured()) return Promise.resolve();
        return rest('visits?id=neq.empty', {
            method: 'DELETE',
            prefer: 'return=minimal'
        }).catch(function (err) {
            console.warn('[backend] visit clear failed:', err.message || err);
        });
    }

    function recordVisitorSession(extra) {
        extra = extra || {};
        return getVisitorIpInfo().then(function (info) {
            var ip = info.ip || '127.0.0.1';
            var all = localVisits();
            var existing = null;
            for (var i = 0; i < all.length; i++) {
                if (all[i].ip === ip) { existing = all[i]; break; }
            }

            var sessionId = '';
            try { sessionId = sessionStorage.getItem('novacart_session_id'); } catch (e) { }
            var isNewSession = !sessionId;
            if (isNewSession) {
                sessionId = 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
                try { sessionStorage.setItem('novacart_session_id', sessionId); } catch (e) { }
            }

            var nowIso = new Date().toISOString();
            var user = extra.user || (window.NC && NC.auth && NC.auth.getUser ? NC.auth.getUser() : null);

            if (!existing) {
                existing = {
                    id: 'v_' + ip.replace(/[^a-zA-Z0-9_-]/g, '_'),
                    ip: ip,
                    visitCount: 1,
                    firstVisit: nowIso,
                    lastVisit: nowIso,
                    userId: user ? user.id : '',
                    userName: user ? (user.name || user.phone || '') : '',
                    userPhone: user ? (user.phone || '') : '',
                    city: info.city || '',
                    region: info.region || '',
                    country: info.country || '',
                    org: info.org || '',
                    device: getVisitorDevice(),
                    actionsCount: 1,
                    lastAction: 'Started session',
                    lastActionAt: nowIso,
                    activities: [
                        {
                            id: 'act_' + Date.now().toString(36) + '0',
                            type: 'session_start',
                            title: 'Entered Store',
                            detail: 'Landing page: ' + (window.location.hash || '#/'),
                            path: window.location.hash || '#/',
                            time: nowIso
                        }
                    ]
                };
            } else {
                if (isNewSession) {
                    existing.visitCount = (existing.visitCount || 1) + 1;
                }
                existing.lastVisit = nowIso;
                if (info.city && !existing.city) existing.city = info.city;
                if (info.region && !existing.region) existing.region = info.region;
                if (info.country && !existing.country) existing.country = info.country;
                if (info.org && !existing.org) existing.org = info.org;
                if (!existing.device) existing.device = getVisitorDevice();
                if (user) {
                    if (user.id) existing.userId = user.id;
                    if (user.name) existing.userName = user.name;
                    if (user.phone) existing.userPhone = user.phone;
                }
                if (isNewSession) {
                    existing.activities = existing.activities || [];
                    existing.activities.unshift({
                        id: 'act_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
                        type: 'session_start',
                        title: 'New Visit Session #' + existing.visitCount,
                        detail: 'Returned to store at ' + (window.location.hash || '#/'),
                        path: window.location.hash || '#/',
                        time: nowIso
                    });
                    existing.actionsCount = (existing.actionsCount || 0) + 1;
                    existing.lastAction = 'New visit session #' + existing.visitCount;
                    existing.lastActionAt = nowIso;
                }
            }

            return saveVisit(existing);
        });
    }

    function logVisitorActivity(action) {
        if (!action || !action.title) return Promise.resolve(null);
        var ip = '';
        try { ip = sessionStorage.getItem(VISITOR_IP_KEY) || ''; } catch (e) { }
        if (!ip) {
            try {
                var cached = JSON.parse(sessionStorage.getItem('novacart_visitor_ip_info') || 'null');
                if (cached && cached.ip) ip = cached.ip;
            } catch (e) { }
        }
        if (!ip) ip = 'Current Visitor';

        var all = localVisits();
        var hit = null;
        for (var i = 0; i < all.length; i++) {
            if (all[i].ip === ip) { hit = all[i]; break; }
        }

        var nowIso = new Date().toISOString();
        var user = (window.NC && NC.auth && NC.auth.getUser ? NC.auth.getUser() : null);

        if (!hit) {
            hit = {
                id: 'v_' + ip.replace(/[^a-zA-Z0-9_-]/g, '_'),
                ip: ip,
                visitCount: 1,
                firstVisit: nowIso,
                lastVisit: nowIso,
                userId: user ? user.id : '',
                userName: user ? (user.name || user.phone || '') : '',
                userPhone: user ? (user.phone || '') : '',
                city: '',
                region: '',
                country: '',
                org: '',
                device: getVisitorDevice(),
                actionsCount: 0,
                lastAction: '',
                lastActionAt: nowIso,
                activities: []
            };
        }

        if (user) {
            if (user.id) hit.userId = user.id;
            if (user.name) hit.userName = user.name;
            if (user.phone) hit.userPhone = user.phone;
        }

        hit.lastVisit = nowIso;
        hit.lastAction = String(action.title + (action.detail ? ' — ' + action.detail : '')).slice(0, 150);
        hit.lastActionAt = nowIso;
        hit.actionsCount = (hit.actionsCount || 0) + 1;

        var item = {
            id: 'act_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            type: action.type || 'action',
            title: action.title,
            detail: action.detail || '',
            path: action.path || (typeof window !== 'undefined' ? window.location.hash : ''),
            time: action.time || nowIso
        };

        hit.activities = hit.activities || [];
        hit.activities.unshift(item);
        if (hit.activities.length > 150) hit.activities.length = 150; // Keep newest 150

        if (user && user.id) {
            try {
                var allU = localUsers();
                var uHit = null;
                for (var j = 0; j < allU.length; j++) {
                    if (allU[j].id === user.id) { uHit = allU[j]; break; }
                }
                if (uHit) {
                    uHit.activities = uHit.activities || [];
                    uHit.activities.unshift(item);
                    if (uHit.activities.length > 150) uHit.activities.length = 150;
                    uHit.lastVisit = nowIso;
                    writeUsersLocal(allU);
                }
            } catch (e) { }
        }

        return saveVisit(hit);
    }

    /* ---------------- push subscriptions (web push notifications) ---------------- */

    function normalizePushSub(rec) {
        rec = rec || {};
        var keys = rec.keys || {};
        return {
            endpoint: String(rec.endpoint || '').trim(),
            userId: String(rec.userId || rec.user_id || '').trim(),
            p256dh: String(rec.p256dh || keys.p256dh || '').trim(),
            auth: String(rec.auth || keys.auth || '').trim(),
            ua: String(rec.ua || '').slice(0, 200),
            createdAt: rec.createdAt || rec.created_at || new Date().toISOString()
        };
    }

    function pushSubToRow(sub) {
        return {
            endpoint: sub.endpoint,
            user_id: sub.userId || '',
            p256dh: sub.p256dh,
            auth: sub.auth,
            ua: sub.ua || '',
            updated_at: new Date().toISOString()
        };
    }

    function rowToPushSub(row) {
        return normalizePushSub({
            endpoint: row.endpoint,
            userId: row.user_id,
            p256dh: row.p256dh,
            auth: row.auth,
            ua: row.ua,
            createdAt: row.created_at
        });
    }

    function localPushSubs() {
        return readCache(CACHE.pushSubs, []).map(normalizePushSub);
    }

    function writePushSubsLocal(list) {
        writeCache(CACHE.pushSubs, list);
    }

    function savePushSubscription(rec) {
        var sub = normalizePushSub(rec);
        if (!sub.endpoint || !sub.p256dh || !sub.auth) {
            return Promise.reject(new Error('Invalid push subscription'));
        }
        var store = function () {
            var all = localPushSubs().filter(function (s) { return s.endpoint !== sub.endpoint; });
            all.unshift(sub);
            writePushSubsLocal(all);
            return sub;
        };
        if (!isConfigured()) return Promise.resolve(store());
        return rest('push_subscriptions', {
            method: 'POST',
            body: pushSubToRow(sub),
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToPushSub(rows[0]) : sub;
        }).catch(function (err) {
            console.warn('[backend] push subscription save failed — run supabase/schema.sql so the push_subscriptions table exists:', err.message || err);
            return store();
        });
    }

    function deletePushSubscription(endpoint) {
        endpoint = String(endpoint || '').trim();
        if (!endpoint) return Promise.resolve();
        var purge = function () {
            writePushSubsLocal(localPushSubs().filter(function (s) { return s.endpoint !== endpoint; }));
        };
        if (!isConfigured()) {
            purge();
            return Promise.resolve();
        }
        return rest('push_subscriptions?endpoint=eq.' + encodeURIComponent(endpoint), {
            method: 'DELETE',
            prefer: 'return=minimal'
        }).then(purge).catch(function (err) {
            console.warn('[backend] push subscription delete failed:', err.message || err);
            purge();
        });
    }

    function listPushSubscriptions() {
        if (!isConfigured()) return Promise.resolve(localPushSubs());
        return rest('push_subscriptions?select=*&order=created_at.desc').then(function (rows) {
            var subs = (rows || []).map(rowToPushSub);
            writePushSubsLocal(subs);
            return subs;
        }).catch(function (err) {
            console.warn('[backend] push subscription read failed, using local cache:', err.message || err);
            return localPushSubs();
        });
    }

    // Ask the send-push Edge Function to deliver a notification.
    // payload: { target: 'all' | 'user', userId, title, body, url, tag, image }
    function sendPush(payload) {
        payload = payload || {};
        var push = cfg.push || {};
        var endpoint = String(push.sendEndpoint || '').trim();
        if (!endpoint && isConfigured()) {
            endpoint = String(supa.url).replace(/\/+$/, '') + '/functions/v1/send-push';
        }
        if (!endpoint) {
            return Promise.reject(new Error('Push is not configured — add your Supabase keys in js/connect.js'));
        }
        var headers = {
            apikey: supa.anonKey,
            // Valid JWT (the public anon key) so the Supabase gateway lets the
            // request through even when the function enforces JWT verification.
            Authorization: 'Bearer ' + supa.anonKey,
            'Content-Type': 'application/json'
        };
        // The shared secret rides in the query string: the gateway's standard
        // CORS allow-list covers apikey/authorization/content-type but not
        // custom headers, so a custom header would make browser preflights
        // fail. The function checks ?psecret= (or the x-push-secret header).
        if (push.sendSecret) {
            endpoint += (endpoint.indexOf('?') === -1 ? '?' : '&') +
                'psecret=' + encodeURIComponent(push.sendSecret);
        }
        return fetch(endpoint, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(payload)
        }).then(function (res) {
            return res.text().then(function (text) {
                var json = null;
                try { json = text ? JSON.parse(text) : null; } catch (e) { }
                if (!res.ok) {
                    var msg = (json && (json.error || json.message)) || text || ('HTTP ' + res.status);
                    throw new Error(msg);
                }
                return json || { ok: true };
            });
        });
    }

    /* ---------------- notifications (in-store popups) ---------------- */

    function normalizeNotification(rec) {
        rec = rec || {};
        var target = String(rec.target || 'all').toLowerCase();
        if (target !== 'user' && target !== 'group') target = 'all';
        return {
            id: String(rec.id || '').trim() || ('n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
            title: String(rec.title || '').trim(),
            body: String(rec.body || '').trim(),
            url: String(rec.url || '').trim(),
            image: String(rec.image || '').trim(),
            target: target,
            group: String(rec.group || rec.group_name || '').trim().toLowerCase(),
            userId: String(rec.userId || rec.user_id || '').trim(),
            createdAt: rec.createdAt || rec.created_at || new Date().toISOString()
        };
    }

    function notificationToRow(n) {
        return {
            id: n.id,
            title: n.title,
            body: n.body,
            url: n.url,
            image: n.image,
            target: n.target,
            group_name: n.group,
            user_id: n.userId,
            created_at: n.createdAt
        };
    }

    function rowToNotification(row) {
        return normalizeNotification({
            id: row.id,
            title: row.title,
            body: row.body,
            url: row.url,
            image: row.image,
            target: row.target,
            group_name: row.group_name,
            user_id: row.user_id,
            created_at: row.created_at
        });
    }

    function localNotifications() {
        return readCache(CACHE.notifications, []).map(normalizeNotification);
    }

    function writeNotificationsLocal(list) {
        writeCache(CACHE.notifications, list);
    }

    function listNotifications() {
        if (!isConfigured()) return Promise.resolve(localNotifications());
        return rest('notifications?select=*&order=created_at.desc&limit=200').then(function (rows) {
            var items = (rows || []).map(rowToNotification);
            writeNotificationsLocal(items);
            return items;
        }).catch(function (err) {
            console.warn('[backend] notification read failed, using local cache — run supabase/schema.sql so the notifications table exists:', err.message || err);
            return localNotifications();
        });
    }

    function saveNotification(rec) {
        var n = normalizeNotification(rec);
        if (!n.title) return Promise.reject(new Error('A notification title is required'));
        var store = function () {
            var all = localNotifications().filter(function (x) { return x.id !== n.id; });
            all.unshift(n);
            writeNotificationsLocal(all);
            return n;
        };
        if (!isConfigured()) return Promise.resolve(store());
        return rest('notifications', {
            method: 'POST',
            body: notificationToRow(n),
            prefer: 'resolution=merge-duplicates,return=representation'
        }).then(function (rows) {
            return rows && rows[0] ? rowToNotification(rows[0]) : n;
        }).catch(function (err) {
            console.warn('[backend] notification save failed — run supabase/schema.sql so the notifications table exists:', err.message || err);
            return store();
        });
    }

    function deleteNotification(id) {
        id = String(id || '').trim();
        if (!id) return Promise.resolve();
        var purge = function () {
            writeNotificationsLocal(localNotifications().filter(function (n) { return n.id !== id; }));
        };
        if (!isConfigured()) {
            purge();
            return Promise.resolve();
        }
        return rest('notifications?id=eq.' + encodeURIComponent(id), {
            method: 'DELETE',
            prefer: 'return=minimal'
        }).then(purge).catch(function (err) {
            console.warn('[backend] notification delete failed:', err.message || err);
            purge();
        });
    }

    /* ---------------- settings ---------------- */

    function defaultSettings() {
        return {
            storeName: 'DolphinMore',
            brandAccent: 'More',
            logoUrl: 'https://i.ibb.co/RkygTTzP/dolphin.jpg',
            apkIconUrl: '',
            tagline: 'Your style our collection.',
            metaDescription: 'A fast, modern shopping experience with free delivery over ₹999 and cash on delivery.',
            heroSlides: [],
            primaryColor: '#4f46e5',
            accentColor: '#f59e0b',
            freeShippingMin: 999,
            shippingFee: 49,
            gstPercent: 18,
            promoText: 'Free delivery over ₹999',
            footerBlurb: 'A modern shopping experience built for speed, with transparent pricing and delivery you can track.',
            contacts: [],
            helpLinks: [
                { label: 'Track order', href: '#/orders' },
                { label: 'Shipping & delivery', href: '#/info/shipping' },
                { label: 'Payment options', href: '#/info/payment' },
                { label: 'Contact us', href: '#/info/contact' }
            ],
            companyLinks: [
                { label: 'About NovaCart', href: '#/info/about' },
                { label: 'Careers', href: '#/info/careers' },
                { label: 'Privacy policy', href: '#/info/privacy' },
                { label: 'Terms of service', href: '#/info/terms' }
            ],
            pages: [
                {
                    slug: 'shipping',
                    title: 'Shipping & delivery',
                    body: 'We deliver across India within 2-4 business days after your order is confirmed.\n' +
                        'Delivery is free on orders over ₹999. A flat ₹49 fee applies below that.\n' +
                        'Cash on delivery is available on every order — pay the delivery partner when your parcel arrives.'
                },
                {
                    slug: 'payment',
                    title: 'Payment options',
                    body: 'This store currently supports cash on delivery only.\n' +
                        'No prepaid payment is required to place an order. Simply confirm your cart and pay on delivery.'
                },
                {
                    slug: 'contact',
                    title: 'Contact us',
                    body: 'Have a question about an order? Reach out using any of the contact options in the footer.\n' +
                        'Our support team replies within 24 hours on business days.',
                    links: [
                        { platform: 'facebook', label: '', href: 'https://www.facebook.com/Dolphinmore' }
                    ]
                },
                {
                    slug: 'about',
                    title: 'About us',
                    body: 'A modern shopping experience built for speed, with transparent pricing and delivery you can track.\n' +
                        'Browse curated products across every category — from electronics and fashion to home and beauty.'
                },
                {
                    slug: 'careers',
                    title: 'Careers',
                    body: 'We are always looking for people who love building great shopping experiences.\n' +
                        'Send your details to us through the contact options in the footer and we will get back to you.'
                },
                {
                    slug: 'privacy',
                    title: 'Privacy policy',
                    body: 'We collect only the information needed to process and deliver your orders, such as your name, contact number and delivery address.\n' +
                        'We never sell your personal data to third parties.'
                },
                {
                    slug: 'terms',
                    title: 'Terms of service',
                    body: 'By placing an order on this store you agree to provide accurate delivery details and to pay for the items you order.\n' +
                        'Prices and availability may change without notice.'
                }
            ],
            adminPassword: null
        };
    }

    function getSettings() {
        return NC.settings || defaultSettings();
    }

    function loadSettings() {
        var local = readCache(CACHE.settings, null);
        if (local) applySettings(local);
        if (!isConfigured()) return Promise.resolve(getSettings());
        return rest('settings?id=eq.1&select=data').then(function (rows) {
            var data = rows && rows[0] && rows[0].data ? rows[0].data : null;
            if (data && Object.keys(data).length) {
                writeCache(CACHE.settings, data);
                applySettings(data);
            }
            return getSettings();
        }).catch(function () {
            return getSettings();
        });
    }

    function saveSettings(data) {
        data = data || {};
        var merged = shallowMerge(defaultSettings(), data);
        // A plain appearance save does not carry adminPassword, so keep the one
        // already stored instead of overwriting it with the default (null).
        if (data.adminPassword === undefined) {
            var current = getSettings().adminPassword;
            merged.adminPassword = current === undefined ? null : current;
        }
        writeCache(CACHE.settings, merged);
        applySettings(merged);
        if (!isConfigured()) return Promise.resolve(merged);
        return rest('settings', {
            method: 'POST',
            body: { id: 1, data: merged, updated_at: new Date().toISOString() },
            prefer: 'resolution=merge-duplicates,return=minimal'
        }).then(function () {
            return merged;
        });
    }

    function shallowMerge(base, patch) {
        var out = {};
        Object.keys(base).forEach(function (k) { out[k] = base[k]; });
        Object.keys(patch).forEach(function (k) {
            if (patch[k] !== undefined && patch[k] !== null) out[k] = patch[k];
        });
        return out;
    }

    /* ---------------- admin password ---------------- */

    // The gate password lives in the Supabase settings row (salt + SHA-256 hash),
    // never in JavaScript config. Until one is set the default below is used.
    var ADMIN_DEFAULT_PASSWORD = 'admin123';

    function hexFromBuffer(buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) {
            return ('0' + b.toString(16)).slice(-2);
        }).join('');
    }

    function randomSalt() {
        var a = new Uint8Array(16);
        var c = window.crypto || window.msCrypto;
        if (c && c.getRandomValues) c.getRandomValues(a);
        else for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
        return hexFromBuffer(a.buffer);
    }

    // Deterministic non-crypto fallback for browsers without SubtleCrypto.
    function fallbackHash(text) {
        var h1 = 0x811c9dc5, h2 = 0x1000193;
        for (var i = 0; i < text.length; i++) {
            var c = text.charCodeAt(i);
            h1 = ((h1 ^ c) * 16777619) >>> 0;
            h2 = ((h2 + c * (i + 1)) * 2654435761) >>> 0;
        }
        return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
    }

    function canSha256() {
        return !!(window.crypto && window.crypto.subtle && window.TextEncoder);
    }

    function hashAdminPassword(password, salt, algo) {
        var text = 'novacart-admin::' + salt + '::' + String(password);
        if (algo === 'sha256' && canSha256()) {
            return window.crypto.subtle
                .digest('SHA-256', new TextEncoder().encode(text))
                .then(hexFromBuffer);
        }
        return Promise.resolve(fallbackHash(text));
    }

    function adminPasswordRecord() {
        var p = getSettings().adminPassword;
        return (p && typeof p === 'object' && p.hash) ? p : null;
    }

    function hasAdminPassword() {
        return !!adminPasswordRecord();
    }

    function verifyAdminPassword(password) {
        var rec = adminPasswordRecord();
        if (!rec) return Promise.resolve(String(password || '') === ADMIN_DEFAULT_PASSWORD);
        return hashAdminPassword(password, rec.salt, rec.algo).then(function (hash) {
            return hash === rec.hash;
        });
    }

    function setAdminPassword(password) {
        var salt = randomSalt();
        var algo = canSha256() ? 'sha256' : 'fallback';
        return hashAdminPassword(password, salt, algo).then(function (hash) {
            var next = shallowMerge(defaultSettings(), getSettings());
            next.adminPassword = {
                salt: salt,
                hash: hash,
                algo: algo,
                updatedAt: new Date().toISOString()
            };
            return saveSettings(next).then(function () {
                return next.adminPassword;
            });
        });
    }

    function clearAdminPassword() {
        var next = shallowMerge(defaultSettings(), getSettings());
        next.adminPassword = null;
        return saveSettings(next);
    }

    /* ---------------- image upload (imgbb) ---------------- */

    function uploadImage(file) {
        if (!hasImgbb()) {
            return Promise.reject(new Error('Add your imgbb API key in js/config.js to enable uploads'));
        }
        var form = new FormData();
        form.append('image', file);
        return fetch('https://api.imgbb.com/1/upload?key=' + encodeURIComponent(imgbbCfg.key), {
            method: 'POST',
            body: form
        }).then(function (res) {
            return res.json();
        }).then(function (json) {
            if (!json || !json.success) {
                var msg = json && json.error && json.error.message ? json.error.message : 'Upload failed';
                throw new Error(msg);
            }
            return (json.data && (json.data.display_url || json.data.url)) || '';
        });
    }

    /* ---------------- apply to storefront ---------------- */

    function applyRecords(records) {
        var visible = (records || []).filter(function (r) { return r.visible !== false; });
        var normalized = visible.map(function (r, i) { return NC.data.normalize(r, i); });
        NC.data.setProducts(normalized);
    }

    function loadProducts() {
        return listProducts().then(function (records) {
            if (!records || !records.length) return NC.data.products;
            applyRecords(records);
            return NC.data.products;
        });
    }

    /* ---------------- branding helpers ---------------- */

    function hexToRgb(hex) {
        var h = String(hex || '').replace('#', '').trim();
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        if (!/^[0-9a-f]{6}$/i.test(h)) return { r: 79, g: 70, b: 229 };
        return {
            r: parseInt(h.slice(0, 2), 16),
            g: parseInt(h.slice(2, 4), 16),
            b: parseInt(h.slice(4, 6), 16)
        };
    }

    function rgbToHex(r, g, b) {
        return '#' + [r, g, b].map(function (v) {
            var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
            return s.length === 1 ? '0' + s : s;
        }).join('');
    }

    function mix(hex, target, amount) {
        var a = hexToRgb(hex);
        var b = hexToRgb(target);
        return rgbToHex(
            a.r + (b.r - a.r) * amount,
            a.g + (b.g - a.g) * amount,
            a.b + (b.b - a.b) * amount
        );
    }

    function rgba(hex, alpha) {
        var c = hexToRgb(hex);
        return 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + alpha + ')';
    }

    function renderBrandName(el, s) {
        var name = s.storeName || 'NovaCart';
        var accent = s.brandAccent || '';
        el.textContent = '';
        if (accent && name.slice(-accent.length) === accent && name.length > accent.length) {
            el.appendChild(document.createTextNode(name.slice(0, name.length - accent.length)));
            var em = document.createElement('em');
            em.textContent = accent;
            el.appendChild(em);
        } else {
            el.textContent = name;
        }
    }

    function renderBrandMark(el, s) {
        el.textContent = '';
        if (s.logoUrl) {
            var img = document.createElement('img');
            img.src = s.logoUrl;
            img.alt = s.storeName || '';
            img.loading = 'lazy';
            el.appendChild(img);
        } else {
            var name = (s.storeName || 'N').trim();
            el.textContent = (name.charAt(0) || 'N').toUpperCase();
        }
    }

    function applyColors(s) {
        var primary = s.primaryColor || '#4f46e5';
        var accent = s.accentColor || '#f59e0b';
        var strong = mix(primary, '#000000', 0.2);
        var light = mix(primary, '#ffffff', 0.5);
        var lightStrong = mix(primary, '#ffffff', 0.68);
        var css = ':root{--brand:' + primary + ';--brand-strong:' + strong + ';--brand-soft:' +
            rgba(primary, 0.12) + ';--accent:' + accent + ';}' +
            '[data-theme="dark"]{--brand:' + light + ';--brand-strong:' + lightStrong + ';--brand-soft:' +
            rgba(primary, 0.22) + ';--accent:' + accent + ';}';
        var styleEl = document.getElementById('nc-brand-style');
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'nc-brand-style';
            document.head.appendChild(styleEl);
        }
        styleEl.textContent = css;
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', primary);
    }

    function renderIconCanvas(img, width, height, isMaskable) {
        try {
            var canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            var ctx = canvas.getContext('2d');
            if (!ctx) return null;

            if (isMaskable) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, width, height);
                var pad = Math.round(width * 0.1);
                var dw = width - (pad * 2);
                var dh = height - (pad * 2);
                var scale = Math.min(dw / (img.width || 1), dh / (img.height || 1));
                var sw = (img.width || 1) * scale;
                var sh = (img.height || 1) * scale;
                var sx = pad + (dw - sw) / 2;
                var sy = pad + (dh - sh) / 2;
                ctx.drawImage(img, sx, sy, sw, sh);
            } else {
                var scale = Math.max(width / (img.width || 1), height / (img.height || 1));
                var sw = (img.width || 1) * scale;
                var sh = (img.height || 1) * scale;
                var sx = (width - sw) / 2;
                var sy = (height - sh) / 2;
                ctx.drawImage(img, sx, sy, sw, sh);
            }
            return canvas.toDataURL('image/png');
        } catch (e) {
            return null;
        }
    }

    function convertImageToIcons(imgUrl, callback) {
        if (!imgUrl) {
            callback(null);
            return;
        }

        fetch(imgUrl, { mode: 'cors' })
            .then(function (res) {
                if (!res.ok) throw new Error('Fetch status ' + res.status);
                return res.blob();
            })
            .then(function (blob) {
                var objectUrl = URL.createObjectURL(blob);
                var img = new Image();
                img.onload = function () {
                    try {
                        var icon192 = renderIconCanvas(img, 192, 192, false);
                        var icon512 = renderIconCanvas(img, 512, 512, false);
                        var iconMaskable = renderIconCanvas(img, 512, 512, true);
                        URL.revokeObjectURL(objectUrl);
                        callback({
                            icon192: icon192,
                            icon512: icon512,
                            iconMaskable: iconMaskable
                        });
                    } catch (e) {
                        URL.revokeObjectURL(objectUrl);
                        callback(null);
                    }
                };
                img.onerror = function () {
                    URL.revokeObjectURL(objectUrl);
                    callback(null);
                };
                img.src = objectUrl;
            })
            .catch(function () {
                var img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = function () {
                    try {
                        var icon192 = renderIconCanvas(img, 192, 192, false);
                        var icon512 = renderIconCanvas(img, 512, 512, false);
                        var iconMaskable = renderIconCanvas(img, 512, 512, true);
                        callback({
                            icon192: icon192,
                            icon512: icon512,
                            iconMaskable: iconMaskable
                        });
                    } catch (e) {
                        callback(null);
                    }
                };
                img.onerror = function () {
                    callback(null);
                };
                img.src = imgUrl;
            });
    }

    function sendToServiceWorker(payload) {
        if (!('serviceWorker' in navigator)) return;
        var send = function (sw) {
            try { if (sw) sw.postMessage(payload); } catch (e) { }
        };
        send(navigator.serviceWorker.controller);
        if (navigator.serviceWorker.ready) {
            navigator.serviceWorker.ready.then(function (reg) {
                if (reg) send(reg.active || reg.waiting || reg.installing);
            }).catch(function () { });
        }
        if (navigator.serviceWorker.getRegistration) {
            navigator.serviceWorker.getRegistration().then(function (reg) {
                if (reg) send(reg.active || reg.waiting || reg.installing);
            }).catch(function () { });
        }
    }

    function syncManifestAndPwa(s) {
        if (!s) return;

        var manifestLink = document.querySelector('link[rel="manifest"]');
        if (!manifestLink) {
            manifestLink = document.createElement('link');
            manifestLink.rel = 'manifest';
            manifestLink.id = 'app-manifest';
            document.head.appendChild(manifestLink);
        }
        if (manifestLink.getAttribute('href') !== 'manifest.json') {
            manifestLink.setAttribute('href', 'manifest.json');
        }

        var manifestSettings = {
            storeName: s.storeName || 'DolphinMore',
            tagline: s.tagline || '',
            primaryColor: s.primaryColor || '#4f46e5',
            metaDescription: s.metaDescription || s.footerBlurb || s.tagline || '',
            iconUrl: s.apkIconUrl || s.logoUrl || ''
        };

        sendToServiceWorker({
            type: 'nc:settings',
            settings: manifestSettings
        });

        var iconUrl = manifestSettings.iconUrl;
        if (iconUrl) {
            convertImageToIcons(iconUrl, function (icons) {
                if (icons) {
                    sendToServiceWorker({
                        type: 'nc:settings',
                        settings: manifestSettings,
                        icons: icons
                    });
                }
            });
        }
    }

    var CONTACT_META = {
        call: { label: 'Call', icon: 'i-phone' },
        whatsapp: { label: 'WhatsApp', icon: 'i-whatsapp' },
        telegram: { label: 'Telegram', icon: 'i-telegram' },
        email: { label: 'Email', icon: 'i-mail' },
        map: { label: 'Location', icon: 'i-pin' },
        url: { label: 'Website', icon: 'i-globe' }
    };

    function contactEscape(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function contactHref(c) {
        var v = String(c.value || '').trim();
        if (!v) return '';
        switch (c.type) {
            case 'call': return 'tel:' + v.replace(/[^\d+]/g, '');
            case 'whatsapp': return 'https://wa.me/' + v.replace(/[^\d]/g, '');
            case 'telegram': return /^https?:/i.test(v) ? v : 'https://t.me/' + v.replace(/^@/, '');
            case 'email': return 'mailto:' + v;
            default: return v;
        }
    }

    function renderStoreContacts(list) {
        var contacts = (list || []).filter(function (c) { return c && String(c.value || '').trim(); });
        document.querySelectorAll('[data-footer-contacts]').forEach(function (col) {
            col.hidden = contacts.length === 0;
        });
        document.querySelectorAll('.footer-grid').forEach(function (grid) {
            grid.classList.toggle('has-contacts', contacts.length > 0);
        });
        document.querySelectorAll('[data-store-contacts]').forEach(function (ul) {
            ul.innerHTML = contacts.map(function (c) {
                var meta = CONTACT_META[c.type] || CONTACT_META.url;
                var label = String(c.label || '').trim() || meta.label;
                var href = contactHref(c);
                var icon = '<svg class="icon" aria-hidden="true"><use href="#' + meta.icon + '"></use></svg>';
                if (!href) return '<li><span class="footer-contact-item">' + icon + contactEscape(label) + '</span></li>';
                var external = /^https?:/i.test(href);
                return '<li><a class="footer-contact-item" href="' + contactEscape(href) + '"' +
                    (external ? ' target="_blank" rel="noopener"' : '') + '>' + icon +
                    contactEscape(label) + '</a></li>';
            }).join('');
        });
    }

    function linkItemMarkup(l) {
        var label = String(l && l.label || '').trim();
        var href = String(l && l.href || '').trim();
        if (!label && !href) return '';
        if (!href) return '<li><span class="footer-link-plain">' + contactEscape(label) + '</span></li>';
        var external = /^https?:/i.test(href);
        return '<li><a href="' + contactEscape(href) + '"' +
            (external ? ' target="_blank" rel="noopener"' : '') + '>' + contactEscape(label || href) + '</a></li>';
    }

    function renderStoreLinks(help, company) {
        document.querySelectorAll('[data-footer-help]').forEach(function (ul) {
            var list = (help || []).filter(function (l) { return l && (l.label || l.href); });
            ul.innerHTML = list.map(linkItemMarkup).join('');
            var col = ul.closest('[data-footer-help-col]');
            if (col) col.hidden = list.length === 0;
        });
        document.querySelectorAll('[data-footer-company]').forEach(function (ul) {
            var list = (company || []).filter(function (l) { return l && (l.label || l.href); });
            ul.innerHTML = list.map(linkItemMarkup).join('');
            var col = ul.closest('[data-footer-company-col]');
            if (col) col.hidden = list.length === 0;
        });
    }

    function absoluteUrl(url) {
        var value = String(url || '').trim();
        if (!value) return '';
        if (/^(https?:|data:|blob:)/i.test(value)) return value;
        if (value.indexOf('//') === 0) return location.protocol + value;
        try { return new URL(value, location.href).href; } catch (e) { return value; }
    }

    function syncSocialMeta(s) {
        var name = s.storeName || 'DolphinMore';
        var title = name + (s.tagline ? ' — ' + s.tagline : '');
        var description = s.metaDescription || s.footerBlurb || '';
        var image = absoluteUrl(s.logoUrl || s.apkIconUrl || 'assets/icon-192.png');

        function setMeta(selector, value) {
            var el = document.querySelector(selector);
            if (el && value) el.setAttribute('content', value);
        }
        setMeta('meta[name="description"]', description);
        setMeta('meta[property="og:site_name"]', name);
        setMeta('meta[property="og:title"]', title);
        setMeta('meta[property="og:description"]', description);
        setMeta('meta[property="og:image"]', image);
        setMeta('meta[property="og:image:alt"]', name);
        setMeta('meta[name="twitter:title"]', title);
        setMeta('meta[name="twitter:description"]', description);
        setMeta('meta[name="twitter:image"]', image);
    }

    function applySettings(data) {
        var s = shallowMerge(defaultSettings(), data || {});
        NC.settings = s;

        document.title = (s.storeName || 'DolphinMore') + (s.tagline ? ' — ' + s.tagline : '');

        syncSocialMeta(s);

        document.querySelectorAll('[data-brand-name]').forEach(function (el) { renderBrandName(el, s); });
        document.querySelectorAll('[data-brand-logo]').forEach(function (el) { renderBrandMark(el, s); });
        document.querySelectorAll('[data-store-name]').forEach(function (el) { el.textContent = s.storeName || ''; });
        document.querySelectorAll('[data-store-blurb]').forEach(function (el) { el.textContent = s.footerBlurb || ''; });
        document.querySelectorAll('[data-promo-text]').forEach(function (el) { el.textContent = s.promoText || ''; });
        renderStoreContacts(s.contacts);
        renderStoreLinks(s.helpLinks, s.companyLinks);

        applyColors(s);

        syncManifestAndPwa(s);

        var apkIcon = s.apkIconUrl || s.logoUrl || 'assets/icon-192.png';
        document.querySelectorAll('[data-pwa-icon]').forEach(function (el) {
            if (el.tagName === 'IMG') {
                el.src = apkIcon;
            } else {
                el.style.backgroundImage = 'url(' + apkIcon + ')';
            }
        });
        document.querySelectorAll('[data-pwa-app-name]').forEach(function (el) {
            el.textContent = 'Install ' + (s.storeName || 'DolphinMore') + ' APK';
        });
        document.querySelectorAll('[data-pwa-install-title]').forEach(function (el) {
            el.textContent = 'Install ' + (s.storeName || 'DolphinMore');
        });
        document.querySelectorAll('[data-pwa-store-title]').forEach(function (el) {
            el.textContent = (s.storeName || 'DolphinMore') + ' — Online Shopping';
        });
        document.querySelectorAll('[data-pwa-dev-name]').forEach(function (el) {
            el.textContent = (s.storeName || 'DolphinMore') + ' Official • Shopping';
        });

        var iconHref = absoluteUrl(s.logoUrl || s.apkIconUrl || 'assets/icon-192.png');
        var appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
        if (appleIcon) appleIcon.setAttribute('href', iconHref);
        var favIcon = document.querySelector('link[rel="icon"]');
        if (favIcon) favIcon.setAttribute('href', iconHref);

        if (NC.store && NC.store.setFreeShippingMin) {
            NC.store.setFreeShippingMin(s.freeShippingMin);
        }
        if (NC.store && NC.store.setShippingFee) {
            NC.store.setShippingFee(s.shippingFee);
        }
        if (NC.store && NC.store.setGstPercent) {
            NC.store.setGstPercent(s.gstPercent);
        }
        return s;
    }

    /* ---------------- storefront bootstrap ---------------- */

    function bootstrapStore() {
        var cachedSettings = readCache(CACHE.settings, null);
        if (cachedSettings) applySettings(cachedSettings);
        else applySettings(defaultSettings());

        var cachedProducts = readCache(CACHE.products, null);
        if (cachedProducts && cachedProducts.length) applyRecords(cachedProducts);

        if (!isConfigured()) return Promise.resolve('local');

        return Promise.all([loadSettings(), loadProducts()]).then(function () {
            return 'supabase';
        }).catch(function (err) {
            console.warn('[backend] falling back to local catalog:', err.message || err);
            return 'local';
        });
    }

    NC.backend = {
        isConfigured: isConfigured,
        hasImgbb: hasImgbb,
        listProducts: listProducts,
        loadProducts: loadProducts,
        saveProduct: saveProduct,
        deleteProduct: deleteProduct,
        importRecords: importRecords,
        listOrders: listOrders,
        saveOrder: saveOrder,
        updateOrderStatus: updateOrderStatus,
        deleteOrder: deleteOrder,
        localOrders: localOrders,
        listReviews: listReviews,
        saveReview: saveReview,
        deleteReview: deleteReview,
        localReviews: localReviews,
        listUsers: listUsers,
        getUser: getUser,
        getUserByPhone: getUserByPhone,
        saveUser: saveUser,
        deleteUser: deleteUser,
        saveUserCart: saveUserCart,
        saveUserCartRemoved: saveUserCartRemoved,
        recordCartRemoval: recordCartRemoval,
        recordVisit: recordVisit,
        localUsers: localUsers,
        listBans: listBans,
        saveBan: saveBan,
        deleteBan: deleteBan,
        clearBansForUser: clearBansForUser,
        setUserBanned: setUserBanned,
        setUserLastIp: setUserLastIp,
        getVisitorIp: getVisitorIp,
        checkBan: checkBan,
        localBans: localBans,
        savePushSubscription: savePushSubscription,
        deletePushSubscription: deletePushSubscription,
        listPushSubscriptions: listPushSubscriptions,
        sendPush: sendPush,
        localPushSubs: localPushSubs,
        listNotifications: listNotifications,
        saveNotification: saveNotification,
        deleteNotification: deleteNotification,
        localNotifications: localNotifications,
        getSettings: getSettings,
        loadSettings: loadSettings,
        saveSettings: saveSettings,
        adminAuth: {
            isSet: hasAdminPassword,
            verify: verifyAdminPassword,
            set: setAdminPassword,
            clear: clearAdminPassword,
            defaultPassword: ADMIN_DEFAULT_PASSWORD
        },
        defaultSettings: defaultSettings,
        applySettings: applySettings,
        applyRecords: applyRecords,
        uploadImage: uploadImage,
        localRecords: localRecords,
        listVisits: listVisits,
        saveVisit: saveVisit,
        deleteVisit: deleteVisit,
        clearVisits: clearVisits,
        recordVisitorSession: recordVisitorSession,
        logVisitorActivity: logVisitorActivity,
        getVisitorIpInfo: getVisitorIpInfo,
        getVisitorDevice: getVisitorDevice,
        localVisits: localVisits,
        resetLocal: function () {
            try {
                localStorage.removeItem(CACHE.products);
                localStorage.removeItem(CACHE.settings);
                localStorage.removeItem(CACHE.orders);
                localStorage.removeItem(CACHE.users);
                localStorage.removeItem(CACHE.bans);
                localStorage.removeItem(CACHE.pushSubs);
                localStorage.removeItem(CACHE.notifications);
                localStorage.removeItem(CACHE.visits);
                localStorage.removeItem(BANS_KEY);
                localStorage.removeItem(REVIEWS_KEY);
                localStorage.removeItem(VISITS_KEY);
                localStorage.removeItem('novacart_visits_init');
            } catch (e) { }
        },
        bootstrapStore: bootstrapStore
    };
})();
