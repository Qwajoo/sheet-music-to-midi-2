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
import { fulfillStripeEvent } from "./stripe.mjs";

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
  { id: "single-3", label: "Single Score", price_usd: 2.99, amount_cents: 299, period: "one-time", billing_period: "none", pages: 3, scope: "3 full pages, cloud recognition", download: true, checkout: "disabled" },
  { id: "starter-15", label: "Starter Pack", price_usd: 4.99, amount_cents: 499, period: "one-time", billing_period: "none", pages: 15, scope: "15 full pages, cloud recognition", download: true, recommended: true, checkout: "disabled" },
  { id: "plus-40", label: "Plus Pack", price_usd: 9.99, amount_cents: 999, period: "one-time", billing_period: "none", pages: 40, scope: "40 full pages, cloud recognition", download: true, checkout: "disabled" },
  { id: "max-100", label: "Max Pack", price_usd: 19.99, amount_cents: 1999, period: "one-time", billing_period: "none", pages: 100, scope: "100 full pages, cloud recognition", download: true, checkout: "disabled" },
];
const ENTRY_TIER_ID = "single-3";

function paymentMode(env) {
  const test = Boolean(env.PAYMENT_TEST_MERCHANT_ID && env.PAYMENT_TEST_PRIVATE_KEY);
  const live = Boolean(env.PAYMENT_MERCHANT_ID && env.PAYMENT_PRIVATE_KEY);
  if (env.SHIPSITE_ENVIRONMENT === "preview") return test ? "test" : "setup";
  return live ? "live" : test ? "test" : "setup";
}
function keysBound(env) {
  return paymentMode(env) !== "setup";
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
    return errorJson(502, "omr_unreachable", { detail: String(err?.message ?? err) });
  }
  if (!omr.ok) return errorJson(omr.status === 422 ? 422 : 502, "could not find printed music");
  let result;
  try {
    result = await omr.json();
  } catch {
    return errorJson(502, "omr_bad_response");
  }
  const pages = Math.max(1, Math.min(Number(result.pages) || 1, available));
  const midiB64 = typeof result.midi_base64 === "string" ? result.midi_base64 : null;
  const xmlB64 = typeof result.musicxml_base64 === "string" ? result.musicxml_base64 : null;
  if (!midiB64 && !xmlB64) return errorJson(502, "could not find printed music");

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

// ── Payments ──────────────────────────────────────────────────────────────
async function handlePayPlan() {
  return jsonResponse({ entry_tier: ENTRY_TIER_ID, currency: "USD", plans: PLANS });
}
async function handlePayStatus(env) {
  const mode = paymentMode(env);
  const products = {};
  for (const tier of PLANS) {
    if (tier.id === "free") continue;
    const pid = env[`STRIPE_PRICE_${tier.id.toUpperCase().replace(/-/g, "_")}`];
    if (typeof pid === "string" && pid.trim()) products[tier.id] = pid.trim();
  }
  return jsonResponse({
    keysBound: keysBound(env),
    mode,
    project: env.SHIPSITE_PROJECT_ID ?? null,
    ready: false,
    plans: PLANS,
    products,
  });
}
async function handlePayCheckout(request, env) {
  const accept = request.headers.get("accept") || "";
  const isNavigation = request.headers.get("sec-fetch-mode") === "navigate" || accept.includes("text/html");
  if (!keysBound(env)) {
    if (isNavigation) {
      const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Credit packs coming soon</title></head><body><main><h1>Credit packs are coming soon</h1><p>Paid credit packs are not on sale yet, and nothing has been charged. The free page preview works today without an account.</p><p><a href="/pricing/">Back to pricing</a> · <a href="/">Try the free converter</a></p></main></body></html>';
      return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
    return errorJson(503, "payments_not_ready", { detail: "Checkout is being prepared. Nothing is charged." });
  }
  if (!env.DB) return errorJson(503, "db_not_configured");
  return errorJson(503, "payments_not_ready", { detail: "Checkout is being prepared. Nothing is charged." });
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
const SERVER_ONLY_EVENTS = new Set(["purchase", "refund", "paid_task", "checkout_started", "checkout_completed", "checkout_expired", "payment_failed"]);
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

async function handleStripeWebhook(request, env) {
  if (request.method !== "POST") return errorJson(405, "method_not_allowed");
  const signature = request.headers.get("stripe-signature") || "";
  const secret = env.STRIPE_WEBHOOK_SECRET || "";
  if (!secret) return errorJson(503, "webhook_not_configured");
  if (!signature) return new Response(null, { status: 204 });
  const raw = await request.text();
  if (!(await verifyStripeSignature(raw, signature, secret))) {
    return errorJson(400, "invalid_signature");
  }
  let event;
  try { event = JSON.parse(raw); } catch { return errorJson(400, "invalid_json"); }
  try {
    const result = await fulfillStripeEvent(event, env);
    if (!result || result.received !== true) return errorJson(500, "fulfillment_failed");
    return jsonResponse({ received: true });
  } catch (err) {
    console.error("stripe_webhook_fulfillment_error", err?.message || err);
    return errorJson(500, "fulfillment_failed");
  }
}

async function verifyStripeSignature(rawBody, header, secret) {
  let timestamp = "";
  const signatures = [];
  for (const part of String(header).split(",")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k === "t") timestamp = v;
    else if (k === "v1" && v) signatures.push(v);
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300 || !signatures.length) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${rawBody}`));
  const expected = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");
  let ok = false;
  for (const sig of signatures) {
    if (sig.length !== expected.length) continue;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
    if (diff === 0) ok = true;
  }
  return ok;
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
  if (path === "/api/pay/plan") return handlePayPlan();
  if (path === "/api/pay/status") return handlePayStatus(env);
  if (path === "/api/pay/checkout") return handlePayCheckout(request, env);
  if (path === "/api/pay/return") return errorJson(503, "payments_not_ready", { detail: "Checkout is being prepared. Nothing is charged." });
  if (path === "/api/pay/webhook") return handleStripeWebhook(request, env);
  if (path === "/api/pay/portal") return errorJson(503, "payments_not_ready", { detail: "No subscriptions on this site: packs never expire and stack." });
  if (path === "/api/_site/contact") return handleContact(request, env);
  if (path === "/api/_site/events") return handleEvents(request, env);
  return errorJson(404, "not_found");
}
