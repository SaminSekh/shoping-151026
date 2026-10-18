/* ============================================================
   NovaCart — on-visit notifications
   Shows notifications posted from the admin panel's Notify tab
   as a popup when a signed-in shopper opens the store. Each
   notification is shown once per shopper (until dismissed).
   Exposes: NC.notify
   ============================================================ */
(function () {
    'use strict';

    var SEEN_PREFIX = 'novacart_seen_notifs_';
    var queued = {};
    var pending = [];
    var current = null;
    var activeViewer = null;
    var closing = false;

    function esc(value) { return NC.ui ? NC.ui.esc(value) : String(value == null ? '' : value); }

    function backend() { return window.NC && NC.backend ? NC.backend : null; }

    function signedInUser() {
        return (window.NC && NC.auth && NC.auth.getUser) ? NC.auth.getUser() : null;
    }

    function seenIds(userId) {
        try {
            var raw = localStorage.getItem(SEEN_PREFIX + userId);
            var arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
    }

    function markSeen(userId, id) {
        try {
            var arr = seenIds(userId);
            if (arr.indexOf(id) === -1) arr.unshift(id);
            if (arr.length > 300) arr.length = 300;
            localStorage.setItem(SEEN_PREFIX + userId, JSON.stringify(arr));
        } catch (e) { }
    }

    function appliesTo(n, user) {
        if (!n || !n.id || !user) return false;
        if (n.target === 'user') return n.userId === user.id;
        if (n.target === 'group') {
            var want = String(n.group || '').toLowerCase();
            if (!want) return false;
            var mine = (user.groups || []).map(function (g) { return String(g || '').toLowerCase(); });
            return mine.indexOf(want) !== -1;
        }
        return true;
    }

    // The session user object does not carry groups; load the account so
    // group-targeted notifications match. Falls back gracefully offline.
    function withGroups(user) {
        var b = backend();
        if (!b || !b.getUser) return Promise.resolve(user);
        return b.getUser(user.id).then(function (account) {
            return {
                id: user.id,
                name: user.name || (account && account.name) || '',
                groups: (account && account.groups) || []
            };
        }).catch(function () {
            return { id: user.id, groups: user.groups || [] };
        });
    }

    function queueKey(userId, id) { return userId + '|' + id; }

    function check() {
        var user = signedInUser();
        if (!user) return;
        var b = backend();
        if (!b || !b.listNotifications) return;
        withGroups(user).then(function (viewer) {
            return b.listNotifications().then(function (items) {
                var seen = seenIds(viewer.id);
                var fresh = (items || []).filter(function (n) {
                    return appliesTo(n, viewer) &&
                        seen.indexOf(n.id) === -1 &&
                        !queued[queueKey(viewer.id, n.id)];
                });
                fresh.forEach(function (n) { queued[queueKey(viewer.id, n.id)] = true; });
                activeViewer = viewer;
                pending = pending.concat(fresh);
                pump();
            });
        }).catch(function (err) {
            console.warn('[notify] could not check notifications:', err && err.message);
        });
    }

    function pump() {
        if (current || !pending.length || !activeViewer) return;
        current = pending.shift();
        show(current, activeViewer);
    }

    function wrapper() {
        var wrap = document.getElementById('visitPopWrap');
        if (wrap) return wrap;
        wrap = document.createElement('div');
        wrap.id = 'visitPopWrap';
        wrap.className = 'visit-pop-wrap';
        wrap.hidden = true;
        document.body.appendChild(wrap);
        return wrap;
    }

    function go(url) {
        url = String(url || '').trim();
        if (!url) return;
        if (/^https?:/i.test(url)) { window.open(url, '_blank', 'noopener'); return; }
        if (url.charAt(0) === '#') { location.hash = url; return; }
        location.href = url;
    }

    function show(n, viewer) {
        var wrap = wrapper();
        var link = String(n.url || '').trim();
        var hasLink = !!link && link !== '#/';
        var image = /^https?:/i.test(String(n.image || '')) ? String(n.image) : '';

        wrap.innerHTML =
            '<div class="visit-pop-scrim" data-vp-dismiss></div>' +
            '<div class="visit-pop" role="dialog" aria-modal="true" aria-label="Store notification" tabindex="-1">' +
                (image ? '<img class="visit-pop-img" src="' + esc(image) + '" alt="" onerror="this.remove()">' : '') +
                '<div class="visit-pop-body">' +
                    '<span class="visit-pop-kicker">' +
                        (NC.ui ? NC.ui.icon('i-bell') : '') + 'Notification</span>' +
                    '<h3 class="visit-pop-title">' + esc(n.title) + '</h3>' +
                    (n.body ? '<p class="visit-pop-text">' + esc(n.body) + '</p>' : '') +
                '</div>' +
                '<div class="visit-pop-actions">' +
                    (hasLink ? '<button class="btn btn-primary btn-sm" type="button" data-vp-go>View</button>' : '') +
                    '<button class="btn btn-outline btn-sm" type="button" data-vp-dismiss>Got it</button>' +
                '</div>' +
            '</div>';

        wrap.hidden = false;
        closing = false;
        var card = wrap.querySelector('.visit-pop');
        if (card) {
            requestAnimationFrame(function () { card.classList.add('in'); });
            try { card.focus({ preventScroll: true }); } catch (e) { }
        }

        function close(thenGo) {
            if (closing) return;
            closing = true;
            markSeen(viewer.id, n.id);
            document.removeEventListener('keydown', onKey);
            if (card) card.classList.remove('in');
            setTimeout(function () {
                wrap.hidden = true;
                wrap.innerHTML = '';
                current = null;
                closing = false;
                if (thenGo) go(link);
                pump();
            }, 360);
        }

        function onKey(e) {
            if (e.key === 'Escape') close();
        }
        document.addEventListener('keydown', onKey);

        Array.prototype.forEach.call(wrap.querySelectorAll('[data-vp-dismiss]'), function (el) {
            el.addEventListener('click', function () { close(); });
        });
        var goBtn = wrap.querySelector('[data-vp-go]');
        if (goBtn) goBtn.addEventListener('click', function () { close(true); });
    }

    function init() {
        setTimeout(check, 2200);
        if (NC.auth && NC.auth.onChange) {
            NC.auth.onChange(function () {
                setTimeout(check, 900);
            });
        }
    }

    NC.notify = {
        init: init,
        check: check
    };
})();
