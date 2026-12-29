// Site session fallbacks used ONLY when handleShipsiteAuth returns null
// (broker unbound). Reads shipsite_sessions written by the auth kit.

const SESSION_COOKIE = "shipsite_session";
const HINT_COOKIE = "shipsite_session_hint";

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(eq + 1).trim()); } catch { return part.slice(eq + 1).trim(); }
  }
  return null;
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function isUnexpired(expiresAt) {
  if (expiresAt == null || expiresAt === "") return true;
  if (typeof expiresAt === "number" || /^\d+$/.test(String(expiresAt))) {
    const n = Number(expiresAt);
    const ms = n < 1e12 ? n * 1000 : n;
    return ms > Date.now();
  }
  const ms = Date.parse(String(expiresAt));
  return Number.isFinite(ms) ? ms > Date.now() : false;
}

async function lookupProfile(db, userSub, email) {
  let name = "";
  let picture = "";
  const queries = [
    ["SELECT * FROM shipsite_auth_identities WHERE provider_id = ? LIMIT 1", userSub],
    ["SELECT * FROM shipsite_auth_identities WHERE user_sub = ? LIMIT 1", userSub],
    ["SELECT * FROM shipsite_auth_identities WHERE user_id = ? LIMIT 1", userSub],
    ["SELECT * FROM users WHERE google_sub = ? LIMIT 1", userSub],
    ["SELECT * FROM users WHERE id = ? LIMIT 1", userSub],
    ["SELECT * FROM users WHERE email = ? LIMIT 1", email],
  ];
  for (const [sql, bind] of queries) {
    if (!bind) continue;
    try {
      const row = await db.prepare(sql).bind(bind).first();
      if (row) {
        name = row.name || row.display_name || "";
        picture = row.picture || row.avatar_url || "";
        if (row.email && !email) email = row.email;
        break;
      }
    } catch { /* table or column absent */ }
  }
  return { name: String(name || ""), picture: String(picture || "") };
}

async function lookupPlan(db, userSub) {
  const queries = [
    [`SELECT plan_key, status FROM shipsite_entitlements WHERE (subject = ? OR user_sub = ? OR user_id = ?) AND (status = 'active' OR status IS NULL) ORDER BY updated_at DESC LIMIT 1`, [userSub, userSub, userSub]],
    [`SELECT plan, status FROM shipsite_subscriptions WHERE (user_sub = ? OR user_id = ?) AND status IN ('active', 'trialing') LIMIT 1`, [userSub, userSub]],
  ];
  for (const [sql, params] of queries) {
    try {
      const row = await db.prepare(sql).bind(...params).first();
      if (row) {
        const plan = String(row.plan_key || row.plan || "pro");
        if (plan && plan !== "free") return { plan, subscription: true };
      }
    } catch { /* try next */ }
  }
  try {
    const row = await db.prepare(
      `SELECT plan FROM shipsite_stripe_orders WHERE buyer_sub = ? AND status IN ('paid', 'completed') ORDER BY updated_at DESC LIMIT 1`,
    ).bind(userSub).first();
    if (row?.plan) return { plan: String(row.plan), subscription: false };
  } catch { /* optional table */ }
  return { plan: "free", subscription: false };
}

export async function handleSessionMe(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || !env?.DB) return json({ signedIn: false }, 401);
  const tokenHash = await sha256Hex(token);
  const db = env.DB;

  let session = null;
  try {
    session = await db.prepare(`SELECT * FROM shipsite_sessions WHERE token_hash = ? LIMIT 1`).bind(tokenHash).first();
  } catch { /* table absent */ }
  if (session) {
    if (!isUnexpired(session.expires_at)) {
      try { await db.prepare(`DELETE FROM shipsite_sessions WHERE token_hash = ?`).bind(tokenHash).run(); } catch {}
      return json({ signedIn: false }, 401);
    }
    const userSub = session.user_sub || session.sub || session.id || "";
    const email = session.user_email || session.email || "";
    const profile = await lookupProfile(db, userSub, email);
    const planInfo = await lookupPlan(db, userSub);
    return json({
      signedIn: true,
      user: { email, name: profile.name, picture: profile.picture },
      plan: planInfo.plan,
      subscription: Boolean(planInfo.subscription),
    });
  }

  // Legacy site sessions table (id = SHA-256 hex token hash).
  try {
    const legacy = await db.prepare(`SELECT * FROM sessions WHERE id = ? LIMIT 1`).bind(tokenHash).first();
    if (legacy && isUnexpired(legacy.expires_at)) {
      const userSub = legacy.user_id || "";
      let email = "", name = "", picture = "";
      try {
        const u = await db.prepare(`SELECT email, name, picture FROM users WHERE id = ? LIMIT 1`).bind(userSub).first();
        if (u) { email = u.email || ""; name = u.name || ""; picture = u.picture || ""; }
      } catch {}
      return json({ signedIn: true, user: { email, name, picture }, plan: "free", subscription: false });
    }
  } catch { /* optional */ }

  return json({ signedIn: false }, 401);
}

function wantsBrowserRedirect(request) {
  if ((request.headers.get("sec-fetch-mode") || "").toLowerCase() === "navigate") return true;
  const accept = (request.headers.get("accept") || "").toLowerCase();
  return accept.includes("text/html") || (request.method === "GET" && !accept.includes("application/json") && !request.headers.get("sec-fetch-mode"));
}

export async function handleSessionLogout(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (token && env?.DB) {
    const tokenHash = await sha256Hex(token);
    try { await env.DB.prepare(`DELETE FROM shipsite_sessions WHERE token_hash = ?`).bind(tokenHash).run(); }
    catch { try { await env.DB.prepare(`UPDATE shipsite_sessions SET expires_at = ? WHERE token_hash = ?`).bind(new Date(0).toISOString(), tokenHash).run(); } catch {} }
    try { await env.DB.prepare(`DELETE FROM sessions WHERE id = ?`).bind(tokenHash).run(); } catch {}
  }
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  const headers = new Headers();
  headers.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0${secure}; HttpOnly; SameSite=Lax`);
  headers.append("Set-Cookie", `${HINT_COOKIE}=; Path=/; Max-Age=0${secure}; SameSite=Lax`);
  headers.set("Cache-Control", "no-store");
  if (wantsBrowserRedirect(request)) {
    headers.set("Location", "/");
    return new Response(null, { status: 303, headers });
  }
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ signedOut: true }), { status: 200, headers });
}
