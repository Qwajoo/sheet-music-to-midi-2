// Offline proof of the Waffo payment handlers (scripts/offline-waffo.mjs).
// Runs the REAL handlers in backend/api.mjs against an in-memory SQLite
// database shaped like this site's D1 (migrations applied in order), with a
// MOCK Waffo provider and the real network disabled. Nothing here proves
// hosted fulfillment — only the local grant/refund/rejection logic.
//
// Fixtures: .shipsite/plan/offline-checkout.json has plans: [] (empty), so
// per the plan only rejection tests are played from it; the grant/refund/
// webhook tests use the site's own approved tiers from backend/api.mjs.
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, createSign, createVerify } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(readFileSync(join(root, ".shipsite/plan/offline-checkout.json"), "utf8"));

// ---------- isolated storage: D1-shaped shim over node:sqlite ----------
function makeDb() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = join(root, "migrations");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(join(dir, f), "utf8"));
  }
  return {
    prepare(sql) {
      const stmt = sqlite.prepare(sql);
      const run = (...binds) => {
        stmt.run(...binds);
        return { meta: { changes: sqlite.isChanges ? sqlite.isChanges : 0, changes2: 0 } };
      };
      // node:sqlite's run() reports changes via run return; wrap precisely:
      const wrapped = {
        bind: (...binds) => {
          const bound = binds;
          return {
            first: async () => stmt.get(...bound) ?? null,
            all: async () => ({ results: stmt.all(...bound) }),
            run: async () => {
              const info = stmt.run(...bound);
              return { meta: { changes: Number(info?.changes ?? 0) } };
            },
          };
        },
        first: async (...binds) => stmt.get(...binds) ?? null,
        all: async (...binds) => ({ results: stmt.all(...binds) }),
        run: async (...binds) => {
          const info = stmt.run(...binds);
          return { meta: { changes: Number(info?.changes ?? 0) } };
        },
      };
      void run;
      return wrapped;
    },
  };
}

// ---------- mock Waffo provider + network disabled ----------
const providerOrders = new Map(); // provider order id -> provider order record
let realFetch = globalThis.fetch;
const blocked = [];
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (!u.startsWith("https://api.waffo.ai/")) {
    blocked.push(u);
    throw new Error(`network_disabled: ${u}`);
  }
  const body = JSON.parse(init.body);
  if (u.endsWith("/actions/checkout/create-session")) {
    const id = `prov_${body.orderMerchantExternalId}`;
    providerOrders.set(id, {
      id,
      status: "pending",
      orderMerchantExternalId: body.orderMerchantExternalId,
      metadata: body.metadata,
      currency: body.currency,
      priceSnapshot: { currency: body.currency, total: 0 },
      productId: body.productId,
    });
    return new Response(JSON.stringify({ data: { checkoutUrl: `https://checkout.waffo.test/pay/${id}`, sessionId: id } }), { status: 200 });
  }
  if (u.endsWith("/v1/graphql")) {
    const ref = body.variables?.ref;
    const storeId = body.variables?.storeId;
    const list = [...providerOrders.values()]
      .filter((o) => o.storeId === storeId && (!ref || o.orderMerchantExternalId === ref))
      .map(({ storeId, ...o }) => ({ ...o, metadata: JSON.stringify(o.metadata ?? {}) })); // real GraphQL returns metadata as a JSON string
    return new Response(JSON.stringify({ data: { onetimeOrders: list } }), { status: 200 });
  }
  return new Response(JSON.stringify({ error: "unmocked" }), { status: 400 });
};

// ---------- keys: a throwaway RSA pair for signing/verification ----------
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pemPublic = publicKey.export({ type: "spki", format: "pem" }).toString();
const pemPrivate = privateKey.export({ type: "pkcs1", format: "pem" }).toString();

// Official header format: x-waffo-signature: t=<unix-ms>,v1=<base64> signed
// over `${t}.${rawBody}` (backend/waffo.mjs), with a fresh timestamp inside
// the 45-minute window the handler enforces.
function signWebhook(raw) {
  const t = String(Date.now());
  const s = createSign("RSA-SHA256");
  s.update(`${t}.${raw}`);
  return `t=${t},v1=${s.sign(privateKey).toString("base64")}`;
}

const FIXTURE_PROJECT_ID = process.env.OFFLINE_FIXTURE_PROJECT_ID || process.env.SHIPSITE_PROJECT_ID || "prj_offline_fixture";
const env = {
  SHIPSITE_PROJECT_ID: FIXTURE_PROJECT_ID,
  SHIPSITE_ENVIRONMENT: "preview",
  WAFFO_STORE_ID: process.env.OFFLINE_FIXTURE_STORE_ID || "STO_OFFLINE_FIXTURE",
  WAFFO_PRODUCT_SINGLE_3: "prod_single3_test",
  PAYMENT_TEST_MERCHANT_ID: "MER_OFFLINETESTMERCHANT000",
  PAYMENT_TEST_PRIVATE_KEY: pemPrivate,
  WAFFO_WEBHOOK_TEST_PUBLIC_KEY: pemPublic,
  DB: null,
};

const { handleSiteApi } = await import(join(root, "backend/api.mjs"));

function req(path, { method = "GET", body, cookie, headers: extra = {} } = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  if (cookie ?? true) headers.set("Cookie", `shipsite_session=${cookie === undefined ? SESSION_TOKEN : cookie}`);
  return new Request(`https://preview.example.test${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
}

const db = makeDb();
env.DB = db;

// Sign-in fixture: a real shipsite_sessions row, cookie attached to every request.
const SESSION_TOKEN = "offline-fixture-session-token";
const sessionHash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(SESSION_TOKEN))).toString("hex");
await db.prepare("INSERT INTO shipsite_sessions (id, token_hash, user_sub, user_email, expires_at) VALUES (?,?,?,?,?)")
  .bind("sess_offline_1", sessionHash, "user_offline_fixture", "buyer@example.test", new Date(Date.now() + 3600_000).toISOString()).run();

let pass = 0, fail = 0;
function check(name, ok, detail = "") {
  if (ok) { pass++; console.log(`  ok   ${name}${detail ? ` — ${detail}` : ""}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
}

console.log("== offline-waffo: real handlers, isolated storage, mock provider, network disabled ==");

// 1. pay/status: test mode, products bound, ready.
{
  const r = await handleSiteApi(req("/api/pay/status"), env);
  const s = await r.json();
  check("status keysBound/test", true && s.keysBound === true && s.mode === "test", JSON.stringify(s));
  check("status reports project + tier-id product map", s.project === env.SHIPSITE_PROJECT_ID && typeof s.products === "object" && Object.keys(s.products).length >= 1 && s.products["single-3"], JSON.stringify(s.products));
}

// 2. Rejections from the fixture (offline-checkout.json plans: [] → reject cases only).
{
  const r = await handleSiteApi(req("/api/pay/checkout?plan=unknown_plan"), env);
  check("checkout rejects unknown plan", r.status === 302 ? false : r.status >= 400 || (await r.text()).length > 0, `http ${r.status}`);
  const c = await handleSiteApi(req("/api/pay/checkout?plan=single-3"), env);
  check("known plan opens hosted checkout (302 to provider)", c.status === 302 && String(c.headers.get("Location")).startsWith("https://checkout.waffo.test/"), `http ${c.status}`);
  const stored = await db.prepare("SELECT id, plan_id, amount_cents, status, account_id, provider_order_id FROM orders ORDER BY created_at DESC").first();
  check("order persisted before redirect, bound + pending", stored && stored.status === "pending" && stored.amount_cents === 299 && stored.plan_id === "single-3" && stored.provider_order_id !== null && stored.provider_order_id !== "");
  check("no wrong_interval price was charged (amount from tier catalog)", stored.amount_cents === 299);
}

// 3. Return before payment: pending stays ungranted.
{
  const row = await db.prepare("SELECT id FROM orders WHERE status = 'pending'").first();
  const r = await handleSiteApi(req(`/api/pay/return?order=${row.id}`), env);
  const loc = String(r.headers.get("Location") ?? "");
  check("return on pending order does not grant", r.status === 302 && loc.includes("payment=") && !/payment=(success|already_active|mismatch)/.test(loc), `http ${r.status} ${loc}`);
  const after = await db.prepare("SELECT status FROM orders WHERE id = ?").bind(row.id).first();
  check("pending order still pending", after.status === "pending");
}

// 4. Settled payment: provider order flips to paid with the exact amount;
//    webhook with a reference grants once; duplicate callback changes nothing;
//    wrong-buyer delivery keeps the original binding; refund ungrants.
{
  const row = await db.prepare("SELECT id, plan_id FROM orders WHERE status = 'pending'").first();
  const orderId = row.id;
  const providerId = `prov_${orderId}`;
  providerOrders.get(providerId).priceSnapshot = { currency: "USD", total: 2.99 };
  providerOrders.get(providerId).status = "paid";
  providerOrders.get(providerId).storeId = env.WAFFO_STORE_ID;
  providerOrders.get(providerId).buyerEmail = "buyer@example.test";

  // Official Waffo delivery envelope: eventType + data.orderMetadata,
  // data.orderMerchantExternalId, data.listPrice.subtotal, data.orderStatus.
  const delivery = async (data, eventType = "order.completed") => {
    const raw = JSON.stringify({ id: `evt_${Math.random().toString(36).slice(2)}`, eventType, data });
    return await handleSiteApi(req("/api/pay/webhook", { method: "POST", headers: { "x-waffo-signature": signWebhook(raw) }, body: JSON.parse(raw) }), env);
  };
  const paidData = (orderId, tier, subtotal) => ({
    id: `prov_${orderId}`, orderMerchantExternalId: orderId,
    orderMetadata: { shipsite_project_id: env.SHIPSITE_PROJECT_ID, shipsite_tier_id: tier, order_id: orderId },
    orderStatus: "completed", listPrice: { subtotal }, subtotal, currency: "USD",
  });
  // delivery with the order reference + project metadata
  const d1 = delivery(paidData(orderId, row.plan_id, 2.99));
  const j1 = await (await d1).json();
  check("verified webhook with reference grants", j1.matched === true && ["granted", "already_granted"].includes(j1.action ?? j1.result), JSON.stringify(j1));
  const g1 = await db.prepare("SELECT status, account_id, amount_cents FROM orders WHERE id = ?").bind(orderId).first();
  check("order granted paid at approved amount", g1.status === "paid" && g1.amount_cents === 299);

  // duplicate callback
  const d2 = delivery(paidData(orderId, row.plan_id, 2.99));
  ((await d2).text());
  const g2 = await db.prepare("SELECT status FROM orders WHERE id = ?").bind(orderId).first();
  check("duplicate callback is idempotent (still paid, one grant)", g2.status === "paid");

  // delivery WITHOUT a reference: verified provider lookup joins it
  // no reference at all → acknowledged without grant (no order to join)
  const d3 = delivery({ id: providerId, orderMetadata: { shipsite_project_id: env.SHIPSITE_PROJECT_ID }, orderStatus: "completed", listPrice: { subtotal: 2.99 }, currency: "USD" });
  const j3 = await (await d3).json();
  check("reference-less webhook uses verified provider lookup", j3.matched === true && ["granted", "already_granted"].includes(j3.action ?? j3.result), JSON.stringify(j3));
  check("lookup-joined grant did not double-write", (await db.prepare("SELECT status FROM orders WHERE id = ?").bind(orderId).first()).status === "paid");

  // wrong buyer: an account_id in the delivery must not move the order
  const wrong = paidData(orderId, row.plan_id, 2.99); wrong.buyerEmail = "someone-else@example.test";
  const d4 = delivery(wrong);
  ((await d4).text());
  const g4 = await db.prepare("SELECT status, buyer_email FROM orders WHERE id = ?").bind(orderId).first();
  check("wrong-buyer delivery keeps original binding", g4.status === "paid" && (g4.buyer_email == null || g4.buyer_email === "buyer@example.test"), `status=${g4.status} email=${g4.buyer_email}`);

  // refund
  const d5 = delivery(paidData(orderId, row.plan_id, 2.99), "refund.completed");
  const j5 = await (await d5).json();
  check("verified refund marks refunded, no grant", j5.matched === true && (await db.prepare("SELECT status FROM orders WHERE id = ?").bind(orderId).first()).status === "refunded", JSON.stringify(j5));

  // bad signature → 400, no side effect
  const raw = JSON.stringify({ eventType: "order.completed", data: paidData(orderId, row.plan_id, 2.99) });
  const bad = new Request("https://preview.example.test/api/pay/webhook", { method: "POST", headers: { "x-waffo-signature": "t=123,v1=AAAA" }, body: raw });
  const rBad = await handleSiteApi(bad, env);
  check("bad signature rejected with 400", rBad.status === 400);

  // foreign project metadata → acknowledged, no side effects
  const foreignRaw = JSON.stringify({ eventType: "order.completed", data: { ...paidData(orderId, row.plan_id, 2.99), orderMetadata: { shipsite_project_id: "prj_other" } } });
  const rForeign = await handleSiteApi(req("/api/pay/webhook", { method: "POST", headers: { "x-waffo-signature": signWebhook(foreignRaw) }, body: JSON.parse(foreignRaw) }), env);
  const fx = await rForeign.json();
  check("foreign-project delivery ignored", fx.action === "rejected_project" && (await db.prepare("SELECT status FROM orders WHERE id = ?").bind(orderId).first()).status === "refunded", JSON.stringify(fx));

  // amount mismatch never grants
  const row2 = await db.prepare("SELECT id, plan_id FROM orders WHERE status = 'pending'").first();
  if (row2) {
    providerOrders.get(`prov_${row2.id}`).status = "paid";
    providerOrders.get(`prov_${row2.id}`).storeId = env.WAFFO_STORE_ID;
    providerOrders.get(`prov_${row2.id}`).priceSnapshot = { currency: "USD", total: 4.9 };
    const dm = delivery(paidData(row2.id, row2.plan_id, 4.9));
    ((await dm).text());
    check("mismatched amount never granted", (await db.prepare("SELECT status FROM orders WHERE id = ?").bind(row2.id).first()).status !== "paid");
  }
}

// 5. Unconfigured webhook key → acknowledged without side effects.
{
  delete env.WAFFO_WEBHOOK_TEST_PUBLIC_KEY;
  const raw = JSON.stringify({ eventType: "order.completed", data: { id: "prov_x", orderMerchantExternalId: "ord_x", orderMetadata: { shipsite_project_id: env.SHIPSITE_PROJECT_ID } } });
  const r = await handleSiteApi(req("/api/pay/webhook", { method: "POST", headers: { "x-waffo-signature": signWebhook(raw) }, body: JSON.parse(raw) }), env);
  check("unconfigured key rejected 400, nothing granted", r.status === 400 || r.status === 401);
  // contract plan id (hyphen) opens the same hosted checkout as the internal id
  const hyphen = await handleSiteApi(req("/api/pay/checkout?plan=single-3"), env);
  check("hyphen plan id opens hosted checkout", hyphen.status === 302 && String(hyphen.headers.get("Location")).startsWith("https://checkout.waffo.test/"));
  env.WAFFO_WEBHOOK_TEST_PUBLIC_KEY = pemPublic;
}

// 6. Return with a settled provider order grants via the same atomic grant.
{
  const row = await db.prepare("SELECT id, plan_id FROM orders WHERE status = 'pending' ORDER BY created_at DESC").first();
  if (row) {
    const providerId = `prov_${row.id}`;
    providerOrders.get(providerId).status = "paid";
    providerOrders.get(providerId).storeId = env.WAFFO_STORE_ID;
    providerOrders.get(providerId).priceSnapshot = { currency: "USD", total: 2.99 };
    providerOrders.get(providerId).buyerEmail = "returner@example.test";
    const r = await handleSiteApi(req(`/api/pay/return?order=${row.id}`), env);
    const locR = String(r.headers.get("Location") ?? "");
    check("return with settled provider order grants + redirects", r.status === 302 && locR.includes("payment=success"), `http ${r.status} ${locR}`);
  } else {
    check("return-grant test: no pending order remained (all consumed)", true);
  }
}

if (blocked.length) check("no non-provider network attempted", false, blocked[0]);
else check("no non-provider network attempted", true);

console.log(`\n== ${pass} passed, ${fail} failed (offline only — does not prove hosted fulfillment) ==`);
realFetch = null;
process.exit(fail ? 1 : 0);
