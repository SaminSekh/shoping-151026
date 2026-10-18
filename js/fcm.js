/* ============================================================
   NovaCart / DolphinMore — Firebase Cloud Messaging (FCM)
   ------------------------------------------------------------
   Manages client-side FCM tokens for web push notifications.
   - Prompts shoppers to allow push notifications for order updates & flash sales
   - Obtains FCM registration device token
   - Syncs token with Supabase (push_subscriptions table)
   - Handles foreground push messages with store toast alerts
   Exposes: NC.fcm
   ============================================================ */

(function () {
    'use strict';

    window.NC = window.NC || {};

    var STORAGE_KEY_ASKED = 'novacart_fcm_asked';
    var STORAGE_KEY_TOKEN = 'novacart_fcm_token';
    var promptEl = null;

    function getCfg() {
        var cfg = window.NC_CONFIG || {};
        return cfg.firebase || {};
    }

    function isConfigured() {
        var fb = getCfg();
        return Boolean(fb && fb.projectId && fb.apiKey && fb.vapidKey);
    }

    function isSupported() {
        return ('Notification' in window) &&
            ('serviceWorker' in navigator) &&
            ('PushManager' in window);
    }

    function permission() {
        return ('Notification' in window) ? Notification.permission : 'unsupported';
    }

    function currentUserId() {
        try {
            var user = NC.auth && NC.auth.getUser ? NC.auth.getUser() : null;
            return user && user.id ? String(user.id) : '';
        } catch (e) {
            return '';
        }
    }

    var messagingInstance = null;

    function getMessaging() {
        if (messagingInstance) return messagingInstance;
        if (!isConfigured() || typeof firebase === 'undefined') return null;

        if (!firebase.apps.length) {
            var fb = getCfg();
            firebase.initializeApp({
                apiKey: fb.apiKey,
                authDomain: fb.authDomain,
                projectId: fb.projectId,
                storageBucket: fb.storageBucket,
                messagingSenderId: fb.messagingSenderId,
                appId: fb.appId,
                measurementId: fb.measurementId
            });
        }

        messagingInstance = firebase.messaging();

        // Listen for messages received while the website is active in the foreground
        messagingInstance.onMessage(function (payload) {
            payload = payload || {};
            var notif = payload.notification || {};
            var data = payload.data || {};
            var title = notif.title || data.title || 'Notification';
            var body = notif.body || data.body || '';

            if (NC.ui && NC.ui.toast) {
                NC.ui.toast(title + (body ? ': ' + body : ''), 'info', 6000);
            }
        });

        return messagingInstance;
    }

    /* ---------------- Token Acquisition & Sync ---------------- */

    function saveToken(token) {
        if (!token) return Promise.resolve();
        try {
            localStorage.setItem(STORAGE_KEY_TOKEN, token);
        } catch (e) { }

        var rec = {
            endpoint: token,
            userId: currentUserId(),
            p256dh: 'fcm',
            auth: 'fcm',
            ua: (navigator.userAgent || '').slice(0, 180)
        };

        if (NC.backend && NC.backend.savePushSubscription) {
            return NC.backend.savePushSubscription(rec).catch(function (err) {
                console.warn('[fcm] Could not save token to backend:', err);
                return rec;
            });
        }
        return Promise.resolve(rec);
    }

    function requestAndGetToken() {
        if (!isSupported()) {
            return Promise.reject(new Error('Push notifications are not supported on this browser'));
        }
        if (!isConfigured()) {
            return Promise.reject(new Error('Firebase is not configured yet in js/connect.js'));
        }

        var messaging = getMessaging();
        if (!messaging) {
            return Promise.reject(new Error('Firebase Messaging SDK could not be loaded'));
        }

        return Notification.requestPermission().then(function (perm) {
            if (perm !== 'granted') {
                throw new Error(perm === 'denied'
                    ? 'Notifications were blocked in your browser settings'
                    : 'Notification permission was dismissed');
            }

            // Register or retrieve service worker
            return navigator.serviceWorker.register('firebase-messaging-sw.js').then(function (registration) {
                return messaging.getToken({
                    vapidKey: getCfg().vapidKey,
                    serviceWorkerRegistration: registration
                });
            });
        }).then(function (token) {
            if (!token) {
                throw new Error('No registration token returned from Firebase');
            }
            return saveToken(token).then(function () {
                return token;
            });
        });
    }

    /* ---------------- Prompt UI ---------------- */

    function hasAsked() {
        try {
            return localStorage.getItem(STORAGE_KEY_ASKED) === '1';
        } catch (e) {
            return false;
        }
    }

    function markAsked() {
        try {
            localStorage.setItem(STORAGE_KEY_ASKED, '1');
        } catch (e) { }
    }

    function hidePrompt() {
        if (!promptEl) return;
        var el = promptEl;
        promptEl = null;
        el.classList.add('out');
        setTimeout(function () {
            if (el.parentNode) el.parentNode.removeChild(el);
        }, 250);
    }

    function showPrompt() {
        if (promptEl || !isConfigured() || !isSupported()) return;
        if (permission() !== 'default' || hasAsked()) return;

        var storeName = (NC.backend && NC.backend.getSettings && NC.backend.getSettings().storeName) || 'DolphinMore';
        var iconUrl = (NC.backend && NC.backend.getSettings && (NC.backend.getSettings().apkIconUrl || NC.backend.getSettings().logoUrl)) || 'assets/icon-192.png';

        promptEl = document.createElement('div');
        promptEl.className = 'push-prompt';
        promptEl.setAttribute('role', 'dialog');
        promptEl.setAttribute('aria-label', 'Turn on notifications');
        promptEl.innerHTML =
            '<span class="push-prompt-icon"><img src="' + iconUrl + '" alt="" onerror="this.src=\'assets/icon-192.png\'"></span>' +
            '<span class="push-prompt-text">' +
            '<b>Turn on notifications</b>' +
            '<span>Get instant order updates & flash deals from ' + storeName + '.</span>' +
            '</span>' +
            '<button class="btn btn-primary btn-sm" type="button" data-fcm-enable>Enable</button>' +
            '<button class="icon-btn" type="button" data-fcm-dismiss aria-label="Not now">&times;</button>';

        document.body.appendChild(promptEl);

        promptEl.addEventListener('click', function (e) {
            if (e.target.closest('[data-fcm-dismiss]')) {
                markAsked();
                hidePrompt();
                return;
            }

            var enableBtn = e.target.closest('[data-fcm-enable]');
            if (!enableBtn) return;
            enableBtn.disabled = true;

            requestAndGetToken().then(function () {
                hidePrompt();
                if (NC.ui && NC.ui.toast) {
                    NC.ui.toast('Notifications enabled! You will receive deals and order updates.', 'success');
                }
            }).catch(function (err) {
                enableBtn.disabled = false;
                if (NC.ui && NC.ui.toast) {
                    NC.ui.toast(err.message || 'Could not enable notifications', 'error');
                }
                if (permission() === 'denied') hidePrompt();
            });
        });
    }

    /* ---------------- Auto-Init ---------------- */

    function init() {
        if (!isSupported()) return;

        if (!isConfigured()) {
            console.info('[FCM] Push notifications ready. To activate, paste your Firebase config & VAPID key into js/connect.js (firebase section).');
            return;
        }

        // If permission was already granted in a previous session, silently refresh & sync token
        if (permission() === 'granted') {
            requestAndGetToken().catch(function (err) {
                console.warn('[FCM] Silent token sync:', err.message || err);
            });
            return;
        }

        // If permission is default, wait 3 seconds after page load and show the friendly prompt
        if (permission() === 'default' && !hasAsked()) {
            setTimeout(showPrompt, 3500);
        }
    }

    // When a shopper signs in, ensure the existing device token is linked with their user ID
    window.addEventListener('nc:auth-changed', function () {
        var token = null;
        try {
            token = localStorage.getItem(STORAGE_KEY_TOKEN);
        } catch (e) { }
        if (token) saveToken(token);
    });

    NC.fcm = {
        isConfigured: isConfigured,
        isSupported: isSupported,
        permission: permission,
        requestPermission: requestAndGetToken,
        showPrompt: showPrompt,
        init: init
    };

    window.addEventListener('load', init);
})();
