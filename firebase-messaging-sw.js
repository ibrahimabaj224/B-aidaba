// Supabase Edge Function « send-push » : envoie une notification Firebase (FCM) au destinataire d'une nouvelle ligne de `notifications`.
// Secrets à créer : FIREBASE_SERVICE_ACCOUNT (contenu du fichier JSON), APP_URL (ex. https://VOTRE-COMPTE.github.io/A-DABA/), PUSH_WEBHOOK_SECRET.
// Désactiver « Verify JWT » pour cette fonction (la sécurité repose sur PUSH_WEBHOOK_SECRET).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SA = JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT") ?? "{}");
const RAW_APP_URL = Deno.env.get("APP_URL") ?? "";
const APP_URL = RAW_APP_URL ? (RAW_APP_URL.endsWith("/") ? RAW_APP_URL : `${RAW_APP_URL}/`) : "";
const SECRET = Deno.env.get("PUSH_WEBHOOK_SECRET") ?? "";
const sb = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
);

const b64url = (input) => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  const unsigned =
    b64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) +
    "." +
    b64url(
      JSON.stringify({
        iss: SA.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    );
  const pem = String(SA.private_key ?? "")
    .replace(/-----[^-]+-----/g, "")
    .replace(/\s+/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: unsigned + "." + b64url(sig),
    }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("Jeton Google refusé : " + JSON.stringify(j));
  return j.access_token;
}

Deno.serve(async (req) => {
  if (!SECRET || req.headers.get("x-push-secret") !== SECRET) {
    return new Response("forbidden", { status: 403 });
  }
  try {
    const body = await req.json();
    const n = body.record ?? body;
    if (!n || !n.recipient_id) return new Response("no recipient");

    const { data: p, error: profileErr } = await sb
      .from("profiles")
      .select("push_token")
      .eq("user_id", n.recipient_id)
      .maybeSingle();

    if (profileErr) {
      return new Response("profile error: " + profileErr.message, { status: 200 });
    }
    if (!p || !p.push_token) return new Response("no token");

    const title = String(n.title ?? "AÏDABA Market");
    const msgBody = String(n.body ?? "");
    const orderId = n.source_id ?? n.order_id ?? "";
    const role = (n.source_type === "order_new" || n.source_type === "new_order") ? "seller" : "customer";
    const url = APP_URL
      ? (orderId ? `${APP_URL}?aidaba_order=${orderId}&aidaba_role=${role}` : APP_URL)
      : "";
    const tag = String(n.id ?? orderId ?? Date.now());
    const iconUrl = APP_URL ? `${APP_URL}icon-192.png` : undefined;

    const token = await accessToken();

    const payload = {
      message: {
        token: p.push_token,
        notification: {
          title,
          body: msgBody,
        },
        data: {
          title,
          body: msgBody,
          url,
          tag,
        },
        android: {
          priority: "HIGH",
          notification: {
            title,
            body: msgBody,
            sound: "default",
            default_sound: true,
          },
        },
        webpush: {
          headers: {
            Urgency: "high",
            TTL: "86400",
          },
          notification: {
            title,
            body: msgBody,
            ...(iconUrl ? { icon: iconUrl } : {}),
            tag,
            renotify: true,
          },
          ...(url ? { fcm_options: { link: url } } : {}),
        },
      },
    };

    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${SA.project_id}/messages:send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const t = await res.text();
      if (res.status === 404 || t.includes("UNREGISTERED")) {
        await sb.from("profiles").update({ push_token: null }).eq("user_id", n.recipient_id);
      }
      return new Response(t, { status: 200 });
    }
    return new Response("ok");
  } catch (e) {
    return new Response(String(e), { status: 200 });
  }
});
