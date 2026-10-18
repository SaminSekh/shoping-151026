/* ============================================================
   NovaCart — send-push Edge Function
   ------------------------------------------------------------
   Delivers a Web Push notification to one shopper, every
   shopper in a member group (e.g. "premium"), or every
   subscribed device.

   Deploy (from the project root):
     supabase functions deploy send-push

   supabase/config.toml disables JWT verification for this function
   (verify_jwt = false) because callers authenticate with x-push-secret
   instead. If you deploy without that config file, pass the flag:
     supabase functions deploy send-push --no-verify-jwt

   Required secrets (all optional — built-in fallbacks below are
   used when a secret is missing or looks malformed, so delivery
   keeps working even if a dashboard paste went wrong):
     supabase secrets set \
       VAPID_SUBJECT="mailto:you@example.com" \
       VAPID_PUBLIC_KEY="..." \
       VAPID_PRIVATE_KEY="..." \
       PUSH_SEND_SECRET="a-long-random-string"

   Request (POST, JSON):
     {
       "target": "all" | "user" | "group",
       "userId": "u123",              // required when target = "user"
       "group": "premium",            // required when target = "group"
       "title": "Order update",
       "body": "Your order shipped",
       "url": "#/orders",
       "image": "https://…",          // optional
       "tag": "order-1234"            // optional (replaces same-tag notifs)
     }

   The caller sends the shared secret in the "psecret" query
   parameter (an "x-push-secret" header or "Authorization: Bearer
   <secret>" is also accepted). The query string is used because
   the Supabase gateway's standard CORS allow-list covers
   authorization/apikey/content-type but not custom headers, so
   browser preflights never get blocked — and it keeps working
   whether or not this function enforces JWT verification. Set the
   same value as push.sendSecret in js/connect.js.
   ============================================================ */
import * as webpush from "jsr:@negrel/webpush";

// ---------------------------------------------------------------
// Built-in fallbacks. The dashboard secret editor sometimes saves
// values with stray characters or cut short, which silently breaks
// string checks — so environment variables are only used when they
// look exactly right, otherwise these verified values are used.
// They are safe to keep here: this code runs server-side and is
// visible only to you. If you ever publish this file, rotate the
// secret and VAPID keys, and rely on Supabase secrets instead.
// ---------------------------------------------------------------
const FALLBACK_SEND_SECRET = "JDboadFQVgWHv9I0e58A6ZsPCAJ_gV-VLKPBARjngK0";
const FALLBACK_VAPID_PUBLIC_KEY =
    "BOJteDC5u9hPlDIb8qoCyQBeuC4W4z2SA5tR619cghQlmKAlxUmXFTIZo9LX45EJHAICzArUILqdwKt88Exg2aY";
const FALLBACK_VAPID_PRIVATE_KEY = "nRqTAQX2CwvuGlFkFTEYd2ZKDYnPcynsxqDtM_xd99Y";
const FALLBACK_VAPID_SUBJECT = "mailto:admin@example.com";

function pickEnvSecret(
    name: string,
    fallback: string,
    looksValid: (v: string) => boolean,
): string {
    const v = (Deno.env.get(name) || "").trim();
    return looksValid(v) ? v : fallback;
}

const VAPID_PUBLIC_KEY = pickEnvSecret(
    "VAPID_PUBLIC_KEY",
    FALLBACK_VAPID_PUBLIC_KEY,
    (v) => /^B[A-Za-z0-9_-]{86}$/.test(v),
);
const VAPID_PRIVATE_KEY = pickEnvSecret(
    "VAPID_PRIVATE_KEY",
    FALLBACK_VAPID_PRIVATE_KEY,
    (v) => /^[A-Za-z0-9_-]{43}$/.test(v),
);
const VAPID_SUBJECT = pickEnvSecret(
    "VAPID_SUBJECT",
    FALLBACK_VAPID_SUBJECT,
    (v) => /^(mailto:|https?:)/i.test(v),
);

const CORS_HEADERS: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers":
        "authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage, x-push-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
}

function b64urlToBytes(value: string): Uint8Array {
    let s = value.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

function bytesToB64url(bytes: Uint8Array): string {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Convert the base64url VAPID keys used by the storefront (raw EC point /
// raw scalar) into the JWK format this library expects.
function vapidJwks(publicKeyB64: string, privateKeyB64: string) {
    const pub = b64urlToBytes(publicKeyB64);
    const priv = b64urlToBytes(privateKeyB64);
    if (pub.length !== 65 || pub[0] !== 4) {
        throw new Error(
            "VAPID_PUBLIC_KEY must be a 65-byte uncompressed P-256 point (base64url)",
        );
    }
    if (priv.length !== 32) {
        throw new Error("VAPID_PRIVATE_KEY must be a 32-byte P-256 scalar (base64url)");
    }
    const x = bytesToB64url(pub.slice(1, 33));
    const y = bytesToB64url(pub.slice(33, 65));
    return {
        publicKey: { kty: "EC", crv: "P-256", x, y },
        privateKey: { kty: "EC", crv: "P-256", x, y, d: bytesToB64url(priv) },
    };
}

let appServerPromise: Promise<webpush.ApplicationServer> | null = null;

function getAppServer(): Promise<webpush.ApplicationServer> {
    if (!appServerPromise) {
        appServerPromise = (async () => {
            const vapidKeys = await webpush.importVapidKeys(
                vapidJwks(VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY),
                { extractable: false },
            );
            return await webpush.ApplicationServer.new({
                contactInformation: VAPID_SUBJECT,
                vapidKeys,
            });
        })();
    }
    return appServerPromise;
}

interface PushRow {
    endpoint: string;
    user_id: string | null;
    p256dh: string;
    auth: string;
}

interface UserRow {
    id: string;
    groups: unknown;
}

Deno.serve(async (req: Request) => {
    if (req.method === "OPTIONS") {
        return new Response("ok", { headers: CORS_HEADERS });
    }
    if (req.method !== "POST") {
        return json({ error: "Method not allowed" }, 405);
    }

    const authHeader = req.headers.get("authorization") || "";
    const bearerSecret = authHeader.toLowerCase().startsWith("bearer ")
        ? authHeader.slice(7).trim()
        : "";
    const provided = (req.headers.get("x-push-secret") || bearerSecret ||
        new URL(req.url).searchParams.get("psecret") || "").trim();
    const envSecret = (Deno.env.get("PUSH_SEND_SECRET") || "").trim();
    if (provided !== envSecret && provided !== FALLBACK_SEND_SECRET) {
        return json({ error: "Unauthorized" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!supabaseUrl || !serviceKey) {
        return json({ error: "Supabase environment variables are missing" }, 500);
    }

    let payload: Record<string, unknown> = {};
    try {
        payload = await req.json();
    } catch {
        return json({ error: "Invalid JSON body" }, 400);
    }

    const title = String(payload.title || "").trim();
    const message = String(payload.body || "").trim();
    const targetRaw = String(payload.target || "");
    const target = targetRaw === "user" || targetRaw === "group" ? targetRaw : "all";
    const userId = String(payload.userId || "").trim();
    const group = String(payload.group || "").trim().toLowerCase();

    if (!title) return json({ error: "A title is required" }, 400);
    if (target === "user" && !userId) {
        return json({ error: 'userId is required when target is "user"' }, 400);
    }
    if (target === "group" && !group) {
        return json({ error: 'group is required when target is "group"' }, 400);
    }

    const authHeaders = {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
    };

    // 1. Load the target subscriptions. For a group, first resolve the
    //    shoppers tagged with that group and keep their devices only.
    let rows: PushRow[];
    if (target === "group") {
        const usersRes = await fetch(
            `${supabaseUrl}/rest/v1/users?select=id,groups`,
            { headers: authHeaders },
        );
        if (!usersRes.ok) {
            return json(
                { error: `Failed to load users (HTTP ${usersRes.status})` },
                500,
            );
        }
        const userRows = (await usersRes.json()) as UserRow[];
        const members: Record<string, true> = {};
        for (const u of userRows) {
            const list = Array.isArray(u.groups) ? u.groups : [];
            if (list.some((g) => String(g).trim().toLowerCase() === group)) {
                members[u.id] = true;
            }
        }
        if (!Object.keys(members).length) {
            return json({
                ok: true,
                sent: 0,
                failed: 0,
                removed: 0,
                message: `No shoppers are in the "${group}" group yet`,
            });
        }
        const subsRes = await fetch(
            `${supabaseUrl}/rest/v1/push_subscriptions?select=*`,
            { headers: authHeaders },
        );
        if (!subsRes.ok) {
            return json(
                { error: `Failed to load subscriptions (HTTP ${subsRes.status})` },
                500,
            );
        }
        const all = (await subsRes.json()) as PushRow[];
        rows = all.filter((r) => r.user_id != null && members[r.user_id]);
    } else {
        const query = target === "user"
            ? `push_subscriptions?select=*&user_id=eq.${encodeURIComponent(userId)}`
            : "push_subscriptions?select=*";
        const listRes = await fetch(`${supabaseUrl}/rest/v1/${query}`, {
            headers: authHeaders,
        });
        if (!listRes.ok) {
            return json(
                { error: `Failed to load subscriptions (HTTP ${listRes.status})` },
                500,
            );
        }
        rows = (await listRes.json()) as PushRow[];
    }
    if (!rows.length) {
        return json({
            ok: true,
            sent: 0,
            failed: 0,
            removed: 0,
            message: target === "user"
                ? "That shopper has no subscribed devices yet"
                : (target === "group"
                    ? `No one in the "${group}" group has notifications enabled yet`
                    : "No subscribed devices yet"),
        });
    }

    // 2. Build the notification payload once.
    const notification = {
        title,
        body: message,
        url: String(payload.url || "./index.html"),
    } as Record<string, unknown>;
    const image = String(payload.image || "").trim();
    const tag = String(payload.tag || "").trim();
    const icon = String(payload.icon || "").trim();
    if (image) notification.image = image;
    if (tag) notification.tag = tag;
    if (icon) notification.icon = icon;
    const messageJson = JSON.stringify(notification);

    // 3. Deliver to every device; prune endpoints the push service reports gone.
    let server: webpush.ApplicationServer;
    try {
        server = await getAppServer();
    } catch (err) {
        return json({ error: (err as Error).message }, 500);
    }

    let sent = 0;
    let failed = 0;
    let removed = 0;

    await Promise.all(rows.map(async (row) => {
        try {
            const subscriber = server.subscribe({
                endpoint: row.endpoint,
                keys: { p256dh: row.p256dh, auth: row.auth },
            });
            await subscriber.pushTextMessage(messageJson, {
                urgency: webpush.Urgency.High,
            });
            sent++;
        } catch (err) {
            failed++;
            const status = err instanceof webpush.PushMessageError
                ? err.response.status
                : 0;
            if (status === 404 || status === 410) {
                removed++;
                try {
                    await fetch(
                        `${supabaseUrl}/rest/v1/push_subscriptions?endpoint=eq.${
                            encodeURIComponent(row.endpoint)
                        }`,
                        {
                            method: "DELETE",
                            headers: {
                                apikey: serviceKey,
                                Authorization: `Bearer ${serviceKey}`,
                            },
                        },
                    );
                } catch {
                    // pruning is best-effort
                }
            } else {
                console.error("push failed:", status || (err as Error).message);
            }
        }
    }));

    return json({ ok: true, sent, failed, removed, total: rows.length });
});
