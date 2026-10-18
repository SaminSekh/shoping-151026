/* ============================================================
   NovaCart / DolphinMore — Firebase Cloud Messaging Service Worker
   ------------------------------------------------------------
   This service worker receives push notifications in the background
   when the browser tab or mobile app is not active.

   Configuration:
   Settings are loaded automatically from js/connect.js (NC_CONNECT.firebase).
   Just paste your Firebase credentials into js/connect.js!
   ============================================================ */

importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.0/firebase-messaging-compat.js');

try {
    importScripts('./js/connect.js');
} catch (e) {
    console.warn('[firebase-messaging-sw] Could not load js/connect.js:', e);
}

(function () {
    'use strict';

    var connect = (self.NC_CONNECT || {});
    var fb = connect.firebase || {};

    if (!fb.projectId) {
        console.info('[firebase-messaging-sw] Firebase credentials not configured yet in js/connect.js');
        return;
    }

    try {
        firebase.initializeApp({
            apiKey: fb.apiKey,
            authDomain: fb.authDomain,
            projectId: fb.projectId,
            storageBucket: fb.storageBucket,
            messagingSenderId: fb.messagingSenderId,
            appId: fb.appId,
            measurementId: fb.measurementId
        });

        var messaging = firebase.messaging();

        messaging.onBackgroundMessage(function (payload) {
            payload = payload || {};
            var notif = payload.notification || {};
            var data = payload.data || {};

            var title = notif.title || data.title || 'DolphinMore';
            var options = {
                body: notif.body || data.body || '',
                icon: notif.icon || data.icon || './assets/icon-192.png',
                badge: './assets/icon-192.png',
                data: {
                    url: data.url || (payload.fcmOptions && payload.fcmOptions.link) || './index.html'
                }
            };

            var image = notif.image || data.image;
            if (image) {
                options.image = image;
            }

            return self.registration.showNotification(title, options);
        });
    } catch (err) {
        console.error('[firebase-messaging-sw] Initialization failed:', err);
    }

    self.addEventListener('notificationclick', function (event) {
        event.notification.close();
        var target = (event.notification.data && event.notification.data.url) || './index.html';
        var base = new URL('./', self.location.href);
        var url;
        try {
            url = new URL(target, base).href;
        } catch (e) {
            url = new URL('./index.html', self.location.href).href;
        }

        event.waitUntil(
            self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
                var sameOrigin = clients.filter(function (c) {
                    return new URL(c.url).origin === self.location.origin;
                });
                if (sameOrigin.length) {
                    var client = sameOrigin[0];
                    if ('navigate' in client && client.url !== url) {
                        return client.navigate(url).then(function (c) {
                            return (c || client).focus();
                        }).catch(function () {
                            return client.focus();
                        });
                    }
                    return client.focus();
                }
                return self.clients.openWindow(url);
            })
        );
    });
})();
