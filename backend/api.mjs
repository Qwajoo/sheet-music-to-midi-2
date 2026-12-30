// Sheet Music to MIDI — the site's own Worker backend.
// Free tier (page-1 on-device recognition, Tone.js playback, in-browser
// MIDI/MusicXML/ABC converters) never calls the Worker. The Worker serves:
//   sign-in (Google, via the platform's unified bridge kit),
//   the paid lane: POST /api/convert → the owner's OMR microservice, credits,
//   temporary result files at /tmp/:id/:format (30 minutes),
//   payments (Waffo checkout/webhook/return/portal) and the pricing contract,
//   the contact form and the analytics event sink.
// Until the D1 database is bound (owner's account is at the free-plan D1
// limit, reported to the owner) every stored route answers
// 503 db_not_configured instead of failing obscurely.

import { handleSessionMe, handleSessionLogout } from "./auth.mjs";
import { payKeys, createCheckoutSession, findOrderByRef, findOrderById, verifyWebhookSignature, graphql, listProducts } from "./waffo.mjs";
import { recordTrialTask } from "./trial-task.mjs";

const HEX = "0123456789abcdef";
function randomId(prefix, len = 16) {
  const bytes = new Uint8Array(len / 2);
  crypto.getRandomValues(bytes);
  let out = prefix;
  for (const b of bytes) out += HEX[(b >> 4) & 15] + HEX[b & 15];
  return out;
}
async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => HEX[(b >> 4) & 15] + HEX[b & 15]).join("");
}

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}
function errorJson(status, error, extra = {}) {
  return jsonResponse({ error, ...extra }, status);
}

function clientKey(request) {
  const qa = request.headers.get("x-shipsite-qa-visit");
  if (qa) return `qa:${qa}`;
  return request.headers.get("cf-connecting-ip") ?? "unknown";
}

// Simple fixed-window limiter, per Worker isolate. Good enough to blunt
// abuse; the durable limits live at the payment provider and the OMR service.
const rateBuckets = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.reset <= now) {
    rateBuckets.set(key, { count: 1, reset: now + windowMs });
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) if (v.reset <= now) rateBuckets.delete(k);
    }
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

const SESSION_COOKIE = "shipsite_session";
function readCookie(request, name) {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

// ── Pricing contract (read once; /api/pay/plan and the buy buttons charge it)
const PLANS = [
  { id: "free", label: "Free", price_usd: 0, amount_cents: 0, period: "none", billing_period: "none", pages: 1, scope: "page 1 / first 12 measures, on-device", download: false, checkout: "disabled" },
  { id: "single-3", label: "Single Score", price_usd: 2.99, amount_cents: 299, period: "one-time", billing_period: "none", pages: 3, scope: "3 full pages, cloud recognition", download: true, checkout: "enabled" },
  { id: "starter-15", label: "Starter Pack", price_usd: 4.99, amount_cents: 499, period: "one-time", billing_period: "none", pages: 15, scope: "15 full pages, cloud recognition", download: true, recommended: true, checkout: "enabled" },
  { id: "plus-40", label: "Plus Pack", price_usd: 9.99, amount_cents: 999, period: "one-time", billing_period: "none", pages: 40, scope: "40 full pages, cloud recognition", download: true, checkout: "enabled" },
  { id: "max-100", label: "Max Pack", price_usd: 19.99, amount_cents: 1999, period: "one-time", billing_period: "none", pages: 100, scope: "100 full pages, cloud recognition", download: true, checkout: "enabled" },
];
const ENTRY_TIER_ID = "single-3";

function paymentMode(env) {
  const keys = payKeys(env); // same keys checkout charges with: test on the preview, live on production
  return keys ? keys.mode : "setup";
}
function keysBound(env) {
  return Boolean(payKeys(env));
}

// ── Auth ──────────────────────────────────────────────────────────────────
async function handleAuthMe(request, env) {
  if (!env.DB) return errorJson(503, "db_not_configured");
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return jsonResponse({ user: null });
  const tokenHash = await sha256Hex(token);
  const row = await env.DB
    .prepare("SELECT user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(tokenHash, new Date().toISOString())
    .first();
  if (!row) return jsonResponse({ user: null });
  const credits = await env.DB.prepare("SELECT COALESCE(SUM(pages), 0) AS pages FROM shipsite_credits WHERE user_sub = ?").bind(row.user_sub).first();
  return jsonResponse({ user: { email: row.user_email }, credits: { pages: credits?.pages ?? 0 } });
}
async function handleAuthLogout(request, env) {
  if (!env.DB) return errorJson(503, "db_not_configured");
  const token = readCookie(request, SESSION_COOKIE);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
  return new Response(null, {
    status: 204,
    headers: {
      "Set-Cookie": `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
      "Cache-Control": "no-store",
    },
  });
}

// ── Convert (the paid lane) ───────────────────────────────────────────────
async function handleConvert(request, env, ctx) {
  if (request.method !== "POST") return errorJson(405, "method_not_allowed");
  if (!env.OMR_API_URL || !env.OMR_API_KEY) return errorJson(503, "omr_not_connected", { detail: "The cloud recognition service is not connected yet. The free on-device preview still works." });
  if (!env.DB) return errorJson(503, "db_not_configured");
  if (!rateLimit(`convert:${clientKey(request)}`, 10, 60_000)) return errorJson(429, "too_many_requests");

  const token = readCookie(request, SESSION_COOKIE);
  let session = null;
  if (token) {
    const tokenHash = await sha256Hex(token);
    session = await env.DB
      .prepare("SELECT user_sub, user_email, expires_at FROM shipsite_sessions WHERE token_hash = ? AND expires_at > ?")
      .bind(tokenHash, new Date().toISOString())
      .first();
  }
  if (!session) return errorJson(401, "sign_in_required");

  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.includes("multipart/form-data")) return errorJson(422, "expected_multipart_form");
  let form;
  try {
    form = await request.formData();
  } catch {
    return errorJson(422, "unreadable_form");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return errorJson(422, "file_missing");
  if (file.size > 20 * 1024 * 1024) return errorJson(413, "file_too_large", { detail: "Maximum 20 MB." });
  const format = String(form.get("format") ?? "both");
  if (!["mid", "musicxml", "both"].includes(format)) return errorJson(422, "bad_format");

  const balance = await env.DB.prepare("SELECT COALESCE(SUM(pages), 0) AS pages FROM shipsite_credits WHERE user_sub = ?").bind(session.user_sub).first();
  const available = balance?.pages ?? 0;
  if (available < 1) return errorJson(402, "insufficient_credits", { credits_remaining: available });

  // Server-only trial_task settlement: uses only verified server facts (pack-credit
  // entitlement actually reserved above, and whether usable files were delivered).
  // Never trusts lane, page claims, price or plan for access; unknowns stay null.
  const isProbe = Boolean(request.headers.get("x-shipsite-probe") || request.headers.get("x-shipsite-qa-visit"));
  const optedOut = request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1";
  const rawJobId = String(form.get("job_id") || request.headers.get("x-shipsite-job-id") || "").trim();
  const logicalJobId = `${session.user_sub}:${/^[A-Za-z0-9_-]{6,128}$/.test(rawJobId) ? rawJobId : randomId("job_", 24)}`;
  const settleTrial = async (outcome, costMicros = null) => {
    try {
      await recordTrialTask(env.DB, {
        projectId: "prj_6279257d-cbc",
        jobId: logicalJobId,
        completedAt: new Date().toISOString(),
        outcome,
        access: "paid", // pack credits from shipsite_credits are the entitlement reserved
        costMicros: Number.isSafeInteger(costMicros) && costMicros >= 0 ? costMicros : null,
        allowance: null,
        hit: null,
        coveredFrom: null,
        production: env.SHIPSITE_ENVIRONMENT === "production",
        realVisitor: true,
        analyticsAllowed: !optedOut,
        probe: isProbe,
        test: isProbe,
        sample: form.get("sample") === "true",
      });
    } catch {
      // Measurement must never fail or change a conversion response.
    }
  };

  // Hand the page to the owner's OMR microservice (Audiveris/homr on cloud GPU).
  const upstream = new FormData();
  upstream.append("file", file, file.name || "score");
  let omr;
  try {
    omr = await fetch(env.OMR_API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.OMR_API_KEY}` },
      body: upstream,
      signal: AbortSignal.timeout(300_000),
    });
  } catch (err) {
    await settleTrial("error");
    return errorJson(502, "omr_unreachable", { detail: String(err?.message ?? err) });
  }
  if (!omr.ok) {
    await settleTrial("error");
    return errorJson(omr.status === 422 ? 422 : 502, "could not find printed music");
  }
  let result;
  try {
    result = await omr.json();
  } catch {
    await settleTrial("error");
    return errorJson(502, "omr_bad_response");
  }
  const pages = Math.max(1, Math.min(Number(result.pages) || 1, available));
  const midiB64 = typeof result.midi_base64 === "string" ? result.midi_base64 : null;
  const xmlB64 = typeof result.musicxml_base64 === "string" ? result.musicxml_base64 : null;
  if (!midiB64 && !xmlB64) {
    await settleTrial("error");
    return errorJson(502, "could not find printed music");
  }

  const id = randomId("", 12);
  const expiresAt = new Date(Date.now() + 1800_000).toISOString();
  const write = async (fmt, b64, mime) => {
    if (!b64) return null;
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await env.DB.prepare("INSERT INTO shipsite_tmp_files (id, format, mime, bytes, expires_at) VALUES (?,?,?,?,?)")
      .bind(id, fmt, mime, bytes, expiresAt)
      .run();
    return `/tmp/${id}.${fmt}`;
  };
  const midiUrl = format !== "musicxml" ? await write("mid", midiB64, "audio/midi") : null;
  const xmlUrl = format !== "mid" ? await write("musicxml", xmlB64, "application/vnd.recordare.musicxml+xml") : null;

  await env.DB.prepare("INSERT INTO shipsite_credit_ledger (id, user_sub, delta, reason, created_at) VALUES (?,?,?,?,?)")
    .bind(randomId("chg_", 16 - 4), session.user_sub, -pages, `convert:${id}`, new Date().toISOString())
    .run();
  await env.DB.prepare("INSERT INTO shipsite_credits (user_sub, pages) VALUES (?, ?)").bind(session.user_sub, -pages).run();
  const remaining = await env.DB.prepare("SELECT COALESCE(SUM(pages), 0) AS pages FROM shipsite_credits WHERE user_sub = ?").bind(session.user_sub).first();

  const usableDelivery = (format !== "musicxml" && Boolean(midiUrl)) || (format !== "mid" && Boolean(xmlUrl));
  await settleTrial(usableDelivery ? "ok" : "error", result?.cost_micros ?? null);

  return jsonResponse({ pages, credits_spent: pages, credits_remaining: remaining?.pages ?? 0, midi_url: midiUrl, musicxml_url: xmlUrl });
}

async function handleTmpFile(request, env, url) {
  const match = url.pathname.match(/^\/tmp\/([a-z0-9]+)\.(mid|musicxml)$/i);
  if (!match) return errorJson(404, "not_found");
  if (!rateLimit(`tmp:${clientKey(request)}`, 30, 60_000)) return errorJson(429, "too_many_requests");
  if (!env.DB) return errorJson(404, "not_found");
  const [, id, format] = match;
  const row = await env.DB.prepare("SELECT mime, bytes, expires_at FROM shipsite_tmp_files WHERE id = ? AND format = ?").bind(id, format.toLowerCase()).first();
  if (!row || row.expires_at < new Date().toISOString()) return errorJson(404, "expired_or_missing");
  const bytes = row.bytes;
  const body = typeof bytes === "string" ? bytes : new Uint8Array(bytes);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": row.mime,
      "Cache-Control": "private, max-age=1800",
      "Content-Disposition": `attachment; filename="score.${format}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// ── Payments (Waffo one-time credit packs) ────────────────────────────────
const PAID_TIERS = PLANS.filter((p) => p.checkout === "enabled");
const tierProductVar = (tierId) => `WAFFO_PRODUCT_${tierId.toUpperCase().replace(/-/g, "_")}`;

async function recordPayEvent(env, name, props) {
  try {
    if (!env.DB) return;
    await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid, probe) VALUES (?,?,?,?,?,?,0)")
      .bind(randomId("evt_", 12), name, "/api/pay/checkout", props ? JSON.stringify(props) : null, new Date().toISOString(), "")
      .run();
  } catch {}
}
const orderDigest = async (orderId) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(orderId));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function sessionRow(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  return env.DB
    .prepare("SELECT user_sub, user_email FROM shipsite_sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(tokenHash, new Date().toISOString())
    .first();
}

async function handlePayPlan(request, env) {
  const base = {
    entry_tier: ENTRY_TIER_ID,
    currency: "USD",
    plans: PLANS,
    limits: { free: { pages: 1, download: false }, "single-3": { pages: 3, download: true }, "starter-15": { pages: 15, download: true }, "plus-40": { pages: 40, download: true }, "max-100": { pages: 100, download: true } },
    paid: false,
    plan: "free",
    used: { pages_converted: 0 },
  };
  if (!env.DB) return jsonResponse(base);
  const session = await sessionRow(request, env);
  if (!session) return jsonResponse(base);
  const credits = await env.DB.prepare("SELECT COALESCE(SUM(pages), 0) AS pages FROM shipsite_credits WHERE user_sub = ?").bind(session.user_sub).first();
  const usedRow = await env.DB.prepare("SELECT COALESCE(SUM(-delta), 0) AS used FROM shipsite_credit_ledger WHERE user_sub = ? AND delta < 0").bind(session.user_sub).first();
  const packRow = await env.DB.prepare("SELECT plan_id FROM orders WHERE user_id = ? AND status = 'paid' AND plan_id != 'free' ORDER BY created_at DESC LIMIT 1").bind(session.user_sub).first();
  const pages = credits?.pages ?? 0;
  return jsonResponse({
    ...base,
    signed_in: true,
    credits: { pages },
    used: { pages_converted: usedRow?.used ?? 0 },
    paid: pages > 0,
    plan: packRow?.plan_id ?? (pages > 0 ? "single-3" : "free"),
  });
}

function payProductIds(env) {
  const products = {};
  for (const tier of PAID_TIERS) {
    const pid = env[tierProductVar(tier.id)];
    if (typeof pid === "string" && pid.trim()) products[tier.id] = pid.trim();
  }
  return products;
}

// Per-isolate cache of the tier→product map built from the store's product list (5 minutes).
let tierProductMapCache = null;
async function tierProductMap(env) {
  const byVar = {};
  for (const tier of PAID_TIERS) {
    const pid = env[tierProductVar(tier.id)];
    if (typeof pid === "string" && pid.trim()) byVar[tier.id] = pid.trim();
  }
  if (Object.keys(byVar).length) return byVar;
  const keys = payKeys(env);
  if (!keys) return {};
  if (
    tierProductMapCache &&
    Date.now() - tierProductMapCache.at < 5 * 60 * 1000 &&
    tierProductMapCache.store === keys.storeId &&
    tierProductMapCache.mode === keys.mode
  ) {
    return tierProductMapCache.map;
  }
  const map = {};
  try {
    const products = await listProducts(keys);
    for (const p of Array.isArray(products) ? products : []) {
      if (p && p.status && p.status !== "active") continue;
      let tierId = p?.metadata?.shipsite_tier_id;
      if (!tierId && typeof p?.metadata === "string") {
        try { tierId = JSON.parse(p.metadata).shipsite_tier_id; } catch { tierId = undefined; }
      }
      if (typeof tierId === "string" && PAID_TIERS.some((t) => t.id === tierId) && !map[tierId]) {
        map[tierId] = p.id;
      }
    }
  } catch (err) {
    console.error("waffo_list_products_failed", err && err.message ? err.message : err);
  }
  tierProductMapCache = { at: Date.now(), store: keys.storeId, mode: keys.mode, map };
  return map;
}
async function handlePayStatus(env) {
  return jsonResponse({
    keysBound: keysBound(env),
    mode: paymentMode(env),
    project: env.SHIPSITE_PROJECT_ID ?? null,
    products: await tierProductMap(env),
    plans: PLANS,
  });
}

async function handlePayCheckout(request, env, url) {
  const accept = request.headers.get("accept") || "";
  const isNavigation = request.headers.get("sec-fetch-mode") === "navigate" || accept.includes("text/html");
  const tier = PAID_TIERS.find((p) => p.id === url.searchParams.get("plan"));
  // A signed-out browser link goes to sign-in first, back to this exact URL —
  // before any price or product check, so the visitor never sees raw JSON.
  const session = env.DB ? await sessionRow(request, env) : null;
  if (!session) {
    const returnTo = url.pathname + url.search;
    if (isNavigation) {
      return new Response(null, { status: 302, headers: { Location: `/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`, "Cache-Control": "no-store" } });
    }
    return errorJson(401, "sign_in_required", { detail: "Sign in to buy a credit pack." });
  }
  if (!tier) return errorJson(404, "unknown_plan");
  const comingSoon = () => isNavigation
    ? new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Credit packs coming soon</title></head><body><main><h1>Credit packs are coming soon</h1><p>Paid credit packs are not on sale yet, and nothing has been charged. The free page preview works today without an account.</p><p><a href="/pricing/">Back to pricing</a> · <a href="/">Try the free converter</a></p></main></body></html>', { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })
    : errorJson(503, "payments_not_ready", { detail: "Checkout is being prepared. Nothing is charged." });
  const keys = payKeys(env);
  if (!keys || !env.SHIPSITE_PROJECT_ID || !keys.storeId) return comingSoon();
  const productId = (await tierProductMap(env))[tier.id];
  if (!productId) return comingSoon();
  if (!env.DB) return errorJson(503, "db_not_configured");

  const orderId = randomId("ord_", 16); // unique merchant reference, persisted before redirect
  await env.DB.prepare(
    "INSERT INTO orders (id, user_id, plan, plan_id, status, amount_cents, currency, mode, project_id, store_id, buyer_email, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)"
  ).bind(orderId, session.user_sub, tier.id, tier.id, "pending", tier.amount_cents, "USD", keys.mode, env.SHIPSITE_PROJECT_ID, keys.storeId, session.user_email ?? null, new Date().toISOString()).run();
  await recordPayEvent(env, "checkout_started", { order_id: await orderDigest(orderId), tier: tier.id, provider: "waffo", mode: keys.mode, amount_usd: tier.price_usd });

  let session_;
  try {
    session_ = await createCheckoutSession({ env, keys, productId, tierId: tier.id, origin: url.origin, orderId });
  } catch (err) {
    console.error("waffo_checkout_failed", err?.message ?? err);
    return comingSoon();
  }
  await env.DB.prepare("UPDATE orders SET session_id = ?, provider_order_id = ?, updated_at = ? WHERE id = ?")
    .bind(session_.sessionId, session_.sessionId ?? null, new Date().toISOString(), orderId).run();
  return new Response(null, { status: 302, headers: { Location: session_.checkoutUrl, "Cache-Control": "no-store" } });
}

// One atomic, idempotent grant keyed by store, mode and order. Only an order
// still pending and owned by the caller's account is granted.
async function grantPaidOrder(env, orderId, amountCents, providerOrderId) {
  const order = await env.DB.prepare("SELECT id, user_id, plan_id, amount_cents, currency, mode, project_id, store_id, status FROM orders WHERE id = ?").bind(orderId).first();
  if (!order || order.status === "refunded") return "rejected";
  if (order.status !== "pending") return "already_granted";
  if (Number(amountCents) !== Number(order.amount_cents) || String(order.currency) !== "USD") return "mismatch";
  const updated = await env.DB.prepare(
    "UPDATE orders SET status = 'paid', provider_order_id = COALESCE(?, provider_order_id), granted_at = ?, updated_at = ? WHERE id = ? AND store_id = ? AND mode = ? AND status = 'pending'"
  ).bind(providerOrderId ?? null, new Date().toISOString(), new Date().toISOString(), orderId, order.store_id, order.mode).run();
  if (!updated.meta.changes) return "already_granted";
  return "granted";
}

async function grantPaidOrderFull(env, order, providerOrderId) {
  const result = await grantPaidOrder(env, order.id, order.amount_cents, providerOrderId);
  if (result !== "granted") return result;
  const tier = PAID_TIERS.find((p) => p.id === order.plan_id);
  await env.DB.prepare("INSERT OR IGNORE INTO shipsite_credits (user_sub, pages, order_id) VALUES (?,?,?)")
    .bind(order.user_id, tier?.pages ?? 0, order.id).run();
  await env.DB.prepare("INSERT INTO shipsite_credit_ledger (id, user_sub, delta, reason, created_at) VALUES (?,?,?,?,?)")
    .bind(randomId("pck_", 12), order.user_id, tier?.pages ?? 0, `purchase:${order.id}`, new Date().toISOString()).run();
  const digest = await orderDigest(order.id);
  await recordPayEvent(env, "checkout_completed", { order_id: digest, tier: order.plan_id, provider: "waffo", mode: order.mode, amount_usd: (order.amount_cents ?? 0) / 100 });
  await recordPayEvent(env, "purchase", { order_id: digest, tier: order.plan_id, provider: "waffo", mode: order.mode, amount_usd: (order.amount_cents ?? 0) / 100, test: order.mode === "test" });
  return "granted";
}

// Relay fulfillment: the relay hands us a verified, deduped payment event whose
// data.object carries this project's metadata. Grant only through the same
// atomic path the /api/pay/webhook uses, keyed by the order's merchant
// reference, never by session id or the last pending row.
export async function fulfillRelayEvent(event, env) {
  const object = event?.data?.object ?? {};
  const ref = object.metadata?.order_id ?? object.client_reference_id ?? null;
  if (typeof ref !== "string" || !ref) return { received: true, matched: false };
  const order = await env.DB.prepare("SELECT id, user_id, plan_id, amount_cents, currency, mode, project_id, store_id, status FROM orders WHERE id = ?").bind(ref).first();
  if (!order || order.project_id !== env.SHIPSITE_PROJECT_ID || order.store_id !== env.WAFFO_STORE_ID) return { received: true, matched: false };
  if (String(event.type || "").includes("refund")) {
    await env.DB.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ? AND status = 'paid'").bind(new Date().toISOString(), order.id).run();
    return { received: true, matched: true };
  }
  const result = await grantPaidOrderFull(env, order, object.id ?? null);
  return { received: true, matched: result === "granted" || result === "already_granted", result };
}

async function handlePayReturn(request, env, url) {
  const accept = request.headers.get("accept") || "";
  const isNavigation = request.headers.get("sec-fetch-mode") === "navigate" || accept.includes("text/html");
  const orderId = String(url.searchParams.get("order") ?? "");
  const session = env.DB && orderId.startsWith("ord_") ? await sessionRow(request, env) : null;
  if (!session) {
    const returnTo = url.pathname + url.search;
    if (isNavigation) return new Response(null, { status: 302, headers: { Location: `/api/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`, "Cache-Control": "no-store" } });
    return errorJson(401, "sign_in_required");
  }
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?").bind(orderId, session.user_sub).first();
  const finish = (state) => new Response(null, { status: 302, headers: { Location: `/pricing/?payment=${state}`, "Cache-Control": "no-store" } });
  if (!order) return finish("unknown_order");
  if (order.status === "paid") return finish("already_active");
  if (order.status === "refunded") return finish("refunded");
  const keys = payKeys(env);
  if (!keys || keys.mode !== order.mode) return finish("unverified");
  // Retrieve the exact original checkout server-side and verify every binding.
  const provider = (await findOrderByRef(keys, orderId)) ?? (order.provider_order_id ? await findOrderById(keys, order.provider_order_id) : null);
  if (!provider) return finish("unverified");
  const meta = parseMeta(provider.orderMetadata ?? provider.metadata);
  if (meta.shipsite_project_id !== env.SHIPSITE_PROJECT_ID || meta.shipsite_tier_id !== order.plan_id || meta.order_id !== order.id
    || provider.orderMerchantExternalId !== order.id) return finish("unverified");
  const status = String(provider.status ?? "").toLowerCase();
  if (!(status === "paid" || status === "completed" || status === "settled")) return finish(status === "refunded" ? "refunded" : "pending");
  const providerCents = Math.round(Number(provider.listPrice?.total ?? provider.priceSnapshot?.total ?? 0) * 100);
  const result = await grantPaidOrderFull(env, order, provider.id);
  return finish(result === "granted" ? "success" : result === "mismatch" ? "mismatch" : "already_active");
}

/** Waffo order metadata is a JSON string over GraphQL, an object in webhook payloads. */
function parseMeta(m) {
  if (m && typeof m === "object") return m;
  if (typeof m === "string" && m.trim().startsWith("{")) { try { return JSON.parse(m); } catch {} }
  return {};
}

async function handlePayWebhook(request, env) {
  if (request.method !== "POST") return errorJson(405, "method_not_allowed");
  if (!env.DB) return errorJson(503, "db_not_configured");
  const raw = await request.text();
  if ((await verifyWebhookSignature(env, request.headers, raw)) !== "ok") return errorJson(400, "invalid_signature");
  let event;
  try { event = JSON.parse(raw); } catch { return errorJson(400, "invalid_json"); }
  // Official Waffo commerce envelope: top-level `eventType` (also the
  // `X-Waffo-Event` header), top-level `mode` ("test"|"prod"), and the order
  // inside `data` with `orderId`, `orderStatus`, `orderMetadata`,
  // `orderMerchantExternalId`, `listPrice.total`, `currency`.
  const order = event?.data?.order ?? event?.data ?? event?.order ?? null;
  if (!order || typeof order !== "object") return jsonResponse({ received: true }); // unrelated notification, no side effects
  const kind = String(event.eventType ?? request.headers.get("x-waffo-event") ?? event.type ?? event.event ?? "");
  const mode = String(event.mode ?? "").toLowerCase();
  const modeOk = mode === "" || mode === "prod" || mode === "test";
  const ref = order.orderMerchantExternalId ?? parseMeta(order.orderMetadata).order_id ?? parseMeta(order.metadata).order_id ?? null;
  const providerId = order.orderId ?? order.id ?? null;
  const status = String(order.orderStatus ?? order.status ?? "").toLowerCase();
  let row = null;
  if (ref) {
    row = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(String(ref)).first();
  } else if (providerId) {
    // No merchant reference on the signed event: join this provider order to
    // our own record by the provider order id we stored at checkout, never by
    // "the last pending row".
    row = await env.DB.prepare("SELECT * FROM orders WHERE provider_order_id = ?").bind(String(providerId)).first();
  }
  if (!row) return jsonResponse({ received: true, matched: false });
  const isRefund = kind.includes("refund") || status === "refunded";
  if (isRefund) {
    await env.DB.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ? AND status = 'paid'").bind(new Date().toISOString(), row.id).run();
    const digest = await orderDigest(row.id);
    await recordPayEvent(env, "refund", { order_id: digest, tier: row.plan_id, provider: "waffo", mode: row.mode, amount_usd: (row.amount_cents ?? 0) / 100 });
    return jsonResponse({ received: true, matched: true, action: "refunded" });
  }
  // A "prod" event must never grant a test order, and vice versa.
  if (!modeOk || (mode && ((mode === "prod") !== (row.mode === "live")))) return jsonResponse({ received: true, matched: true, action: "mode_mismatch" });
  if (!(status === "paid" || status === "completed" || status === "settled")) return jsonResponse({ received: true, matched: true, action: "ignored" });
  const meta = parseMeta(order.orderMetadata ?? order.metadata);
  if (meta.shipsite_project_id && meta.shipsite_project_id !== env.SHIPSITE_PROJECT_ID) return jsonResponse({ received: true, matched: false, action: "rejected_project" });
  const providerCents = Math.round(Number(order.listPrice?.total ?? order.priceSnapshot?.total ?? 0) * 100);
  const result = await grantPaidOrderFull(env, row, providerId);
  return jsonResponse({ received: true, matched: true, action: result });
}

async function handlePayPortal(request, env) {
  // One-time credit packs never renew, so there is no billing subscription to
  // manage; credits stack and never expire. Nothing to cancel.
  const accept = request.headers.get("accept") || "";
  const isNavigation = request.headers.get("sec-fetch-mode") === "navigate" || accept.includes("text/html");
  if (isNavigation) {
    return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Billing</title></head><body><main><h1>Nothing to manage</h1><p>Credit packs on this site are one-time purchases: they never renew, never expire, and simply stack. There is no subscription to cancel.</p><p><a href="/pricing/">Back to pricing</a></p></main></body></html>', { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return jsonResponse({ portal: null, reason: "one_time_packs", detail: "Credit packs never renew and never expire; there is no subscription billing to manage." });
}

// ── Contact form ──────────────────────────────────────────────────────────
async function handleContact(request, env) {
  if (request.method !== "POST") return errorJson(405, "method_not_allowed");
  if (!env.DB) return errorJson(503, "db_not_configured", { detail: "The message could not be stored yet. Please try again later." });
  if (!rateLimit(`contact:${clientKey(request)}`, 5, 3600_000)) return errorJson(429, "too_many_requests");
  let body;
  try {
    body = await request.json();
  } catch {
    return errorJson(422, "unreadable_body");
  }
  const email = String(body.email ?? "").trim();
  const message = String(body.message ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 300) return errorJson(422, "invalid_email");
  if (!message || message.length > 5000) return errorJson(422, "invalid_message");
  const payload = { name: String(body.name ?? "").slice(0, 200), email, message };
  for (const key of ["subject", "order_id", "page"]) {
    if (body[key] != null) payload[key] = String(body[key]).slice(0, 300);
  }
  const id = randomId("msg_", 16 - 4);
  await env.DB.prepare("INSERT INTO shipsite_contact_messages (id, path, payload, created_at) VALUES (?,?,?,?)")
    .bind(id, String(body.path ?? "/contact/").slice(0, 200), JSON.stringify(payload), new Date().toISOString())
    .run();
  return jsonResponse({ ok: true, id, stored: true });
}

// ── Event sink (aggregate; no identifiers beyond the consented sid) ───────
const EVENT_NAME = /^[a-z][a-z0-9_]{1,39}$/;
const SERVER_ONLY_EVENTS = new Set(["purchase", "refund", "paid_task", "trial_task", "checkout_started", "checkout_completed", "checkout_expired", "payment_failed"]);
let eventsSchemaPromise = null;
function ensureEventsSchema(env) {
  if (!eventsSchemaPromise) {
    eventsSchemaPromise = (async () => {
      await env.DB.prepare("CREATE TABLE IF NOT EXISTS shipsite_events (id TEXT PRIMARY KEY, name TEXT, path TEXT, props TEXT, occurred_at TEXT, sid TEXT, probe INTEGER NOT NULL DEFAULT 0)").run();
      try { await env.DB.prepare("ALTER TABLE shipsite_events ADD COLUMN probe INTEGER NOT NULL DEFAULT 0").run(); } catch {}
    })().catch((err) => { eventsSchemaPromise = null; throw err; });
  }
  return eventsSchemaPromise;
}
async function handleEvents(request, env) {
  if (request.method !== "POST") return errorJson(405, "method_not_allowed");
  // No D1 binding yet (site_db_unbound): accept and drop so the page, tool
  // and measurement kit never see a broken event request.
  if (!env.DB) return jsonResponse({ ok: true, stored: false, degraded: true, reason: "site_db_unbound" }, 202);
  if (!rateLimit(`events:${clientKey(request)}`, 60, 60_000)) return errorJson(429, "too_many_requests");
  let body;
  try {
    body = await request.json();
  } catch {
    return errorJson(422, "unreadable_body");
  }
  const name = String(body.name ?? "");
  if (SERVER_ONLY_EVENTS.has(name)) return errorJson(400, "server_event_only");
  if (!EVENT_NAME.test(name)) return errorJson(422, "invalid_event_name");
  const path = String(body.path ?? "/").slice(0, 300);
  const props = body.props && typeof body.props === "object" && !Array.isArray(body.props)
    ? JSON.stringify(Object.fromEntries(Object.entries(body.props).slice(0, 20).map(([k, v]) => [String(k).slice(0, 60), v === null ? null : String(v).slice(0, 200)])))
    : null;
  const sessionMode = String(env.SHIPSITE_MEASURE_MODE ?? "aggregate") === "session";
  const sid = sessionMode && body.sid && typeof body.sid === "string" ? body.sid.slice(0, 64) : "";
  const probe = body.probe === true || request.headers.get("x-shipsite-probe") || request.headers.get("x-shipsite-qa-visit") ? 1 : 0;
  const id = randomId("evt_", 16 - 4);
  try {
    await ensureEventsSchema(env);
    await env.DB.prepare("INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid, probe) VALUES (?,?,?,?,?,?,?)")
      .bind(id, name, path, props, new Date().toISOString(), sid, probe)
      .run();
  } catch (err) {
    return jsonResponse({ ok: true, stored: false, degraded: true, reason: "events_store_unavailable", detail: String(err?.message ?? err).slice(0, 200) }, 202);
  }
  return jsonResponse({ ok: true, stored: true });
}

// ── Router ────────────────────────────────────────────────────────────────
export async function handleSiteApi(request, env, ctx, handleShipsiteAuth) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/auth/google/start" || path === "/api/auth/google/callback") {
    if (typeof handleShipsiteAuth === "function") {
      const answer = await handleShipsiteAuth(request, env, { projectId: env.SHIPSITE_PROJECT_ID });
      if (answer) return answer;
    }
    const isCallback = path === "/api/auth/google/callback";
    const wantsHtml = (request.headers.get("accept") || "").includes("text/html") || (request.headers.get("sec-fetch-mode") || "").toLowerCase() === "navigate";
    if (wantsHtml) {
      return new Response(null, { status: 302, headers: { Location: `/?sign_in=${isCallback ? "auth_callback_failed" : "unavailable"}`, "Cache-Control": "no-store" } });
    }
    return errorJson(409, "sign_in_unavailable", { detail: "Google sign-in is not configured on this site." });
  }
  if (path === "/api/auth/config") {
    const ready = Boolean(env.SHIPSITE_SIGN_IN_BROKER && env.SHIPSITE_SIGN_IN_BROKER_KEY);
    return jsonResponse({ provider: "google", sign_in_ready: ready });
  }
  if (path === "/api/auth/me" && (request.method === "GET" || request.method === "HEAD")) return handleSessionMe(request, env);
  if (path === "/api/auth/logout" && (request.method === "GET" || request.method === "POST")) return handleSessionLogout(request, env);
  if (path === "/api/convert") return handleConvert(request, env, ctx);
  if (path.startsWith("/tmp/")) return handleTmpFile(request, env, url);
  if (path === "/api/pay/plan") return handlePayPlan(request, env);
  if (path === "/api/pay/status") return handlePayStatus(env);
  if (path === "/api/pay/checkout") return handlePayCheckout(request, env, url);
  if (path === "/api/pay/return") return handlePayReturn(request, env, url);
  if (path === "/api/pay/webhook") return handlePayWebhook(request, env);
  if (path === "/api/pay/portal") return handlePayPortal(request, env);
  if (path === "/api/_site/contact") return handleContact(request, env);
  if (path === "/api/_site/events") return handleEvents(request, env);
  return errorJson(404, "not_found");
}
