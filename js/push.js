/* ============================================================
   NovaCart — Web Push notifications
   Subscribes this device to push notifications (VAPID), keeps the
   subscription in sync with Supabase (localStorage fallback) and
   shows the one-tap "enable notifications" prompt.
   Exposes: NC.push
   ============================================================ */
(function () {
    'use strict';

    var cfg = (window.NC_CONFIG || {});
    var pushCfg = cfg.push || {};

    var KEYS = {
        asked: 'novacart_push_asked'
    };

    var PROMPT_DELAY = 4000;
    var promptEl = null;
    var promptTimer = null;

    function $(sel) { return document.querySelector(sel); }
    function esc(value) { return NC.ui ? NC.ui.esc(value) : String(value == null ? '' : value); }

    function toast(message, type) {
        if (NC.ui && NC.ui.toast) NC.ui.toast(message, type || 'info');
    }

    function backend() { return NC.backend; }

    function vapidKey() { return String(pushCfg.vapidPublicKey || '').trim(); }
    function isConfigured() { return !!vapidKey(); }

    function isSupported() {
        return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);
    }

    function isIos() {
        return /iPhone|iPad|iPod/i.test(navigator.userAgent) && !window.MSStream;
    }

    function isStandalone() {
        return window.matchMedia('(display-mode: standalone)').matches ||
            window.navigator.standalone === true;
    }

    function permission() {
        return ('Notification' in window) ? Notification.permission : 'unsupported';
    }

    function urlBase64ToUint8Array(base64String) {
        var padding = '='.repeat((4 - base64String.length % 4) % 4);
        var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        var rawData = window.atob(base64);
        var output = new Uint8Array(rawData.length);
        for (var i = 0; i < rawData.length; i++) output[i] = rawData.charCodeAt(i);
        return output;
    }

    function getRegistration() {
        if (!('serviceWorker' in navigator)) return Promise.resolve(null);
        return navigator.serviceWorker.ready.then(function (reg) {
            return reg || null;
        }).catch(function () { return null; });
    }

    function currentSubscription() {
        return getRegistration().then(function (reg) {
            if (!reg || !reg.pushManager) return null;
            return reg.pushManager.getSubscription();
        });
    }

    function currentUserId() {
        try {
            var user = NC.auth && NC.auth.getUser ? NC.auth.getUser() : null;
            return user && user.id ? String(user.id) : '';
        } catch (e) {
            return '';
        }
    }

    function recordFromSub(sub) {
        var json = {};
        try { json = sub.toJSON ? sub.toJSON() : {}; } catch (e) { }
        var keys = json.keys || {};
        return {
            endpoint: sub.endpoint,
            userId: currentUserId(),
            p256dh: keys.p256dh || '',
            auth: keys.auth || '',
            ua: (navigator.userAgent || '').slice(0, 180)
        };
    }

    function saveRecord(rec) {
        var b = backend();
        if (b && b.savePushSubscription) return b.savePushSubscription(rec);
        return Promise.resolve(rec);
    }

    function deleteRecord(endpoint) {
        var b = backend();
        if (b && b.deletePushSubscription) return b.deletePushSubscription(endpoint);
        return Promise.resolve();
    }

    /* ---------------- public state ---------------- */

    function status() {
        return currentSubscription().then(function (sub) {
            return {
                supported: isSupported(),
                configured: isConfigured(),
                permission: permission(),
                subscribed: !!sub,
                endpoint: sub ? sub.endpoint : ''
            };
        });
    }

    function requestPermission() {
        return new Promise(function (resolve) {
            var result;
            try {
                result = Notification.requestPermission(function (perm) { resolve(perm); });
            } catch (e) {
                resolve('denied');
                return;
            }
            if (result && typeof result.then === 'function') {
                result.then(resolve).catch(function () { resolve('denied'); });
            } else if (result) {
                resolve(result);
            }
        });
    }

    /* ---------------- enable / disable ---------------- */

    function enable() {
        if (!isSupported()) {
            return Promise.reject(new Error('This browser does not support notifications'));
        }
        if (!isConfigured()) {
            return Promise.reject(new Error('Push notifications are not configured yet'));
        }
        if (isIos() && !isStandalone()) {
            return Promise.reject(new Error('On iPhone or iPad, first add this app to your Home Screen, then enable notifications inside it.'));
        }
        markAsked();

        return getRegistration().then(function (reg) {
            if (!reg || !reg.pushManager) {
                throw new Error('The app service worker is not ready. Reload the page and try again.');
            }
            return requestPermission().then(function (perm) {
                if (perm !== 'granted') {
                    throw new Error(perm === 'denied'
                        ? 'Notifications are blocked in your browser settings'
                        : 'Notifications were not allowed');
                }
                return reg.pushManager.getSubscription().then(function (existing) {
                    if (existing) return existing;
                    return reg.pushManager.subscribe({
                        userVisibleOnly: true,
                        applicationServerKey: urlBase64ToUint8Array(vapidKey())
                    });
                });
            });
        }).then(function (sub) {
            return saveRecord(recordFromSub(sub)).then(function () {
                return sub;
            });
        });
    }

    function disable() {
        return currentSubscription().then(function (sub) {
            if (!sub) return null;
            var endpoint = sub.endpoint;
            return sub.unsubscribe().then(function () {
                return deleteRecord(endpoint);
            });
        });
    }

    // Silent upkeep: when permission is already granted, make sure this
    // device has a live subscription and that the stored row points at the
    // current shopper (e.g. after sign-in on a shared device).
    function sync() {
        if (!isSupported() || !isConfigured()) return Promise.resolve(false);
        if (permission() !== 'granted') return Promise.resolve(false);
        return currentSubscription().then(function (sub) {
            if (sub) {
                return saveRecord(recordFromSub(sub)).then(function () { return true; });
            }
            return enable().then(function () { return true; }).catch(function () { return false; });
        }).catch(function () { return false; });
    }

    /* ---------------- send (via the send-push Edge Function) ---------------- */

    function send(payload) {
        var b = backend();
        if (b && b.sendPush) return b.sendPush(payload);
        return Promise.reject(new Error('Push sending is not available'));
    }

    /* ---------------- in-app prompt ---------------- */

    function askedAlready() {
        try { return localStorage.getItem(KEYS.asked) === '1'; } catch (e) { return true; }
    }

    function markAsked() {
        try { localStorage.setItem(KEYS.asked, '1'); } catch (e) { }
    }

    function shouldAsk() {
        if (!isSupported() || !isConfigured()) return false;
        if (permission() !== 'default') return false;
        if (isIos() && !isStandalone()) return false;
        return !askedAlready();
    }

    function anyModalOpen() {
        return !!document.querySelector('.lightbox:not([hidden]), .modal:not([hidden])');
    }

    function schedulePrompt(attempts) {
        promptTimer = setTimeout(function () {
            if (!shouldAsk()) return;
            if (anyModalOpen() || document.visibilityState !== 'visible') {
                if (attempts < 12) schedulePrompt(attempts + 1);
                return;
            }
            showPrompt();
        }, attempts === 0 ? PROMPT_DELAY : 5000);
    }

    function promptIcon() {
        var s = (NC.backend && NC.backend.getSettings) ? NC.backend.getSettings() : null;
        return (s && (s.apkIconUrl || s.logoUrl)) || 'assets/icon-192.png';
    }

    function promptName() {
        var s = (NC.backend && NC.backend.getSettings) ? NC.backend.getSettings() : null;
        return (s && s.storeName) || 'the store';
    }

    function showPrompt() {
        if (promptEl || !shouldAsk()) return;
        promptEl = document.createElement('div');
        promptEl.className = 'push-prompt';
        promptEl.setAttribute('role', 'dialog');
        promptEl.setAttribute('aria-label', 'Enable notifications');
        promptEl.innerHTML =
            '<span class="push-prompt-icon"><img src="' + esc(promptIcon()) + '" alt="" onerror="this.src=\'assets/icon-192.png\'"></span>' +
            '<span class="push-prompt-text">' +
            '<b>Turn on notifications</b>' +
            '<span>Instant order updates and offers from ' + esc(promptName()) + '.</span>' +
            '</span>' +
            '<button class="btn btn-primary btn-sm" type="button" data-push-enable>Enable</button>' +
            '<button class="icon-btn" type="button" data-push-dismiss aria-label="Not now">' +
            (NC.ui ? NC.ui.icon('i-close') : '&times;') +
            '</button>';
        document.body.appendChild(promptEl);

        promptEl.addEventListener('click', function (e) {
            if (e.target.closest('[data-push-dismiss]')) {
                markAsked();
                hidePrompt();
                return;
            }
            var enableBtn = e.target.closest('[data-push-enable]');
            if (!enableBtn) return;
            enableBtn.disabled = true;
            enable().then(function () {
                toast('Notifications enabled', 'success');
                hidePrompt();
            }).catch(function (err) {
                enableBtn.disabled = false;
                toast((err && err.message) || 'Could not enable notifications', 'error');
                if (permission() === 'denied') hidePrompt();
            });
        });
    }

    function hidePrompt() {
        if (!promptEl) return;
        var el = promptEl;
        promptEl = null;
        el.classList.add('out');
        setTimeout(function () {
            if (el.parentNode) el.parentNode.removeChild(el);
        }, 220);
    }

    /* ---------------- boot ---------------- */

    function init() {
        if (!isSupported()) return;

        // Background re-subscription requested by the service worker.
        if (navigator.serviceWorker) {
            navigator.serviceWorker.addEventListener('message', function (event) {
                var data = event.data;
                if (data && data.type === 'nc:push-resync') sync();
            });
        }

        sync();

        // Keep the stored row linked to the signed-in shopper.
        if (NC.auth && NC.auth.onChange) {
            NC.auth.onChange(function () { sync(); });
        }

        if (shouldAsk()) {
            clearTimeout(promptTimer);
            schedulePrompt(0);
        }
    }

    NC.push = {
        init: init,
        enable: enable,
        disable: disable,
        sync: sync,
        send: send,
        status: status,
        showPrompt: showPrompt,
        hidePrompt: hidePrompt,
        isSupported: isSupported,
        isConfigured: isConfigured,
        isIos: isIos,
        isStandalone: isStandalone,
        permission: permission
    };
})();
