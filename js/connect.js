/* ============================================================
   NovaCart — connection keys
   ------------------------------------------------------------
   Put ALL of your keys and secrets in this one file.

   After editing, reload the site. If a value is left empty the
   site falls back to storing data in this browser only (localStorage),
   so nothing breaks.

   1. Supabase  -> https://app.supabase.com  (Project Settings > API)
        url     : your Project URL, e.g. https://abcd1234.supabase.co
        anonKey : the "anon public" API key
        Run supabase/schema.sql once in the Supabase SQL editor.

   2. imgbb     -> https://api.imgbb.com/  (Get API key)
        Used by the admin panel to upload product images.

   3. Admin password : set/changed from the admin panel (Security tab).
      It is stored in your Supabase settings row, salted + hashed.
      Convenience protection only, NOT real security.

   Shoppers sign up / sign in with a mobile number + password.
   Anything in a front-end file is public. The Supabase anon
   key is designed to be public — keep your RLS policies restrictive.
   ============================================================ */
var _root = typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window);
_root.NC_CONNECT = {
    supabase: {
        // Base project URL (NOT the /rest/v1/ endpoint).
        url: 'https://kfxebetprtsltdqylgjb.supabase.co',
        anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtmeGViZXRwcnRzbHRkcXlsZ2piIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4OTI2OTQsImV4cCI6MjEwNzQ2ODY5NH0.kuSiOTlIfOJHPacsWEQW4VhBW0GpUKq2eV62YWzH53A',
        apiSchema: 'public'
    },

    imgbb: {
        key: '7b541261ad09636b74fee714473fe7fc'
    },

    auth: {
        // true = block shopping until the user signs in.
        required: false,
        // Internal domain used to turn a mobile number into an email
        // (Supabase Auth needs an email under the hood).
        domain: 'phone.novacart.local'
    },

    push: {
        // Web Push (VAPID). The PUBLIC key below is safe to ship in the
        // front-end. The matching PRIVATE key must NEVER be here — it lives
        // only in the send-push Edge Function (Supabase secret
        // VAPID_PRIVATE_KEY).
        vapidPublicKey: 'BOJteDC5u9hPlDIb8qoCyQBeuC4W4z2SA5tR619cghQlmKAlxUmXFTIZo9LX45EJHAICzArUILqdwKt88Exg2aY',
        // Where "Send notification" lives: your Supabase project URL +
        // /functions/v1/<function slug>. Leave commented out to use
        // <supabase url>/functions/v1/send-push automatically.
        // sendEndpoint: 'https://kfxebetprtsltdqylgjb.supabase.co/functions/v1/send-push',
        // Shared secret sent with each send request. Must match the
        // PUSH_SEND_SECRET secret (or the built-in fallback in the
        // Edge Function).
        sendSecret: 'JDboadFQVgWHv9I0e58A6ZsPCAJ_gV-VLKPBARjngK0'
    },

    firebase: {
        // Firebase Cloud Messaging (FCM)
        // --------------------------------------------------------
        // 1. In Firebase Console (https://console.firebase.google.com):
        //    Project Settings > General > Your apps > Web app (</>)
        apiKey: 'AIzaSyAkxYUO9GFH425Bi69tSWhSDQNnxkrsY9I',
        authDomain: 'dolphinmore-b41a1.firebaseapp.com',
        projectId: 'dolphinmore-b41a1',
        storageBucket: 'dolphinmore-b41a1.firebasestorage.app',
        messagingSenderId: '296314206193',
        appId: '1:296314206193:web:64cba8b57b2f6fb178b650',
        measurementId: 'G-TV516G0CGJ',
        // 2. In Firebase Console:
        //    Project Settings > Cloud Messaging > Web configuration > Web Push certificates > Generate key pair
        vapidKey: 'BGoxDiH2N7JwjzxQOo4_80ur673h00V2KkmgiLl1Qrv057zopFRbAK-juzScifwJ5Be0xcaRoNsIk-QUodPppqM'
    }
};
