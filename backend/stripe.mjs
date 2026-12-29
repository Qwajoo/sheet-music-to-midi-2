// Shared Stripe fulfillment for /api/pay/webhook and /api/pay/relay.
// fulfillStripeEvent receives an ALREADY VERIFIED Stripe event.

export const STRIPE_TIERS = {
  "single-3": { amountCents: 299, currency: "usd", credits: 3, period: "one-time" },
  "starter-15": { amountCents: 499, currency: "usd", credits: 15, period: "one-time" },
  "plus-40": { amountCents: 999, currency: "usd", credits: 40, period: "one-time" },
  "max-100": { amountCents: 1999, currency: "usd", credits: 100, period: "one-time" },
};

export function expectedProjectId(env) {
  return env?.SHIPSITE_PROJECT_ID || "prj_6279257d-cbc";
}

const ensuredDbs = new WeakSet();

async function ensureTables(db) {
  if (ensuredDbs.has(db)) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_stripe_events (
    event_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    order_id TEXT,
    created_at TEXT NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS shipsite_stripe_orders (
    order_id TEXT PRIMARY KEY,
    session_id TEXT,
    payment_intent TEXT,
    buyer_sub TEXT,
    buyer_email TEXT,
    plan TEXT,
    price_id TEXT,
    currency TEXT,
    amount INTEGER,
    livemode INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    subscription_id TEXT,
    refunded_at TEXT,
    project_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`).run();
  ensuredDbs.add(db);
}

function piOf(obj) {
  return typeof obj.payment_intent === "string" ? obj.payment_intent : (obj.payment_intent?.id || "");
}

function subOf(obj) {
  return typeof obj.subscription === "string" ? obj.subscription : (obj.subscription?.id || "");
}

export async function fulfillStripeEvent(event, env) {
  if (!event || !event.id || !event.type) return false;
  if (!env?.DB) return false;
  const db = env.DB;
  await ensureTables(db);

  const obj = event?.data?.object || {};
  const livemode = event.livemode ? 1 : (obj.livemode ? 1 : 0);
  const now = new Date().toISOString();
  const projectId = expectedProjectId(env);
  const eventProject = obj.metadata?.shipsite_project_id || null;

  // 1. Dedupe by Stripe event id across webhook and relay.
  const prior = await db.prepare(`SELECT event_id FROM shipsite_stripe_events WHERE event_id = ?`).bind(event.id).first();
  if (prior) return { received: true, duplicate: true };

  // Acknowledge unrelated project events without side effects.
  if (eventProject && eventProject !== projectId) {
    return { received: true, ignored: true };
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const sessionId = String(obj.id || "");
    const orderId = String(obj.metadata?.order_id || obj.client_reference_id || sessionId);
    if (obj.payment_status !== "paid") {
      // Unpaid session stays pending; do NOT burn the business-effect key so a later async_payment_succeeded still grants.
      await db.batch([
        db.prepare(`INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'checkout_unpaid', ?, ?)`).bind(event.id, orderId, now),
        db.prepare(`INSERT INTO shipsite_stripe_orders (order_id, session_id, payment_intent, buyer_sub, buyer_email, plan, price_id, currency, amount, livemode, status, subscription_id, project_id, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
          ON CONFLICT(order_id) DO UPDATE SET status = CASE WHEN shipsite_stripe_orders.status = 'paid' THEN 'paid' ELSE 'pending' END, updated_at = excluded.updated_at`).bind(
          orderId, sessionId, piOf(obj) || null, obj.metadata?.user_sub || obj.metadata?.buyer_sub || null,
          obj.customer_details?.email || obj.customer_email || null,
          obj.metadata?.shipsite_tier_id || null, obj.line_items?.data?.[0]?.price?.id || null,
          String(obj.currency || "usd").toLowerCase(), obj.amount_total ?? null, livemode, subOf(obj) || null, projectId, now, now,
        ),
      ]);
      return { received: true, pending: true };
    }

    // Business-effect dedupe by order: a second event kind for the same paid order never double-grants.
    const bizKey = `order:${orderId}`;
    const priorBiz = await db.prepare(`SELECT event_id FROM shipsite_stripe_events WHERE event_id = ?`).bind(bizKey).first();
    if (priorBiz) {
      await db.prepare(`INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'checkout_dedupe', ?, ?)`).bind(event.id, orderId, now).run();
      return { received: true, duplicateOrder: true };
    }

    const rawTierId = obj.metadata?.shipsite_tier_id || null;
    const tier = rawTierId ? tierFor(rawTierId) : null;
    const tierId = tier ? (STRIPE_TIERS[rawTierId] ? rawTierId : LEGACY_TIER_IDS[rawTierId]) : null;
    if (tierId && !tier) return { received: false, error: "unknown_tier" };
    const currency = String(obj.currency || tier?.currency || "usd").toLowerCase();
    if (tier && currency !== tier.currency) return { received: false, error: "currency_mismatch" };
    const amount = obj.amount_total ?? tier?.amountCents ?? null;
    const buyerSub = obj.metadata?.user_sub || obj.metadata?.buyer_sub || obj.metadata?.subject || null;
    const buyerEmail = obj.customer_details?.email || obj.customer_email || null;
    const priceId = obj.line_items?.data?.[0]?.price?.id || obj.metadata?.price_id || null;
    const credits = tier?.credits || 0;

    const stmts = [
      db.prepare(`INSERT INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'order_granted', ?, ?)`).bind(bizKey, orderId, now),
      db.prepare(`INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'checkout_paid', ?, ?)`).bind(event.id, orderId, now),
      db.prepare(`INSERT INTO shipsite_stripe_orders (order_id, session_id, payment_intent, buyer_sub, buyer_email, plan, price_id, currency, amount, livemode, status, subscription_id, project_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?)
        ON CONFLICT(order_id) DO UPDATE SET status = 'paid', payment_intent = excluded.payment_intent, updated_at = excluded.updated_at`).bind(
        orderId, sessionId, piOf(obj) || null, buyerSub, buyerEmail, tierId, priceId, currency, amount, livemode, subOf(obj) || null, projectId, now, now,
      ),
    ];

    if (buyerSub && credits > 0) {
      stmts.push(
        db.prepare(`INSERT OR IGNORE INTO shipsite_credit_ledger (id, user_sub, delta, reason, created_at) VALUES (?, ?, ?, 'stripe_purchase', ?)`).bind(`stripe:${orderId}`, buyerSub, credits, now),
        db.prepare(`INSERT INTO shipsite_credits (user_sub, pages, added_at) VALUES (?, ?, ?)`).bind(buyerSub, credits, now),
      );
    }

    // Also mark a matching site pre-checkout order paid when present (orders table from migrations/0002).
    if (orderId) {
      stmts.push(
        db.prepare(`UPDATE orders SET status = 'paid' WHERE id = ? AND (status IS NULL OR status != 'refunded')`).bind(orderId),
      );
    }

    await db.batch(stmts);
    return { received: true };
  }

  if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
    const orderId = String(obj.metadata?.order_id || obj.client_reference_id || obj.id || "");
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, ?, ?, ?)`).bind(event.id, event.type === "checkout.session.expired" ? "checkout_expired" : "payment_failed", orderId, now),
      db.prepare(`UPDATE shipsite_stripe_orders SET status = CASE WHEN status = 'paid' THEN status ELSE ? END, updated_at = ? WHERE order_id = ?`).bind(event.type === "checkout.session.expired" ? "expired" : "failed", now, orderId),
    ]);
    return { received: true };
  }

  if (event.type === "charge.refunded" || event.type === "refund.created" || event.type === "refund.updated" || event.type === "charge.refund.updated") {
    const refundId = event.type === "refund.created" || event.type === "refund.updated" ? String(obj.id || "") : String(obj.refunds?.data?.[0]?.id || obj.id || event.id);
    const pi = piOf(obj) || (event.type === "charge.refunded" ? String(obj.payment_intent || "") : "");
    const bizKey = `refund:${refundId}`;
    const priorRefund = await db.prepare(`SELECT event_id FROM shipsite_stripe_events WHERE event_id = ?`).bind(bizKey).first();
    if (priorRefund) return { received: true, duplicate: true };

    let orderRow = null;
    if (pi) {
      try { orderRow = await db.prepare(`SELECT order_id, buyer_sub, plan FROM shipsite_stripe_orders WHERE payment_intent = ? LIMIT 1`).bind(pi).first(); } catch {}
    }
    if (!orderRow && obj.metadata?.order_id) {
      try { orderRow = await db.prepare(`SELECT order_id, buyer_sub, plan FROM shipsite_stripe_orders WHERE order_id = ? LIMIT 1`).bind(String(obj.metadata.order_id)).first(); } catch {}
    }
    const orderId = orderRow?.order_id || String(obj.metadata?.order_id || pi || refundId);
    const stmts = [
      db.prepare(`INSERT INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'refund_id', ?, ?)`).bind(bizKey, orderId, now),
      db.prepare(`INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'refund', ?, ?)`).bind(event.id, orderId, now),
      db.prepare(`UPDATE shipsite_stripe_orders SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE order_id = ?`).bind(now, now, orderId),
      db.prepare(`UPDATE orders SET status = 'refunded' WHERE id = ? OR provider_order_id = ?`).bind(orderId, pi || orderId),
    ];
    const refundTier = orderRow?.plan ? tierFor(orderRow.plan) : null;
    if (orderRow?.buyer_sub && refundTier) {
      const credits = refundTier.credits;
      stmts.push(
        db.prepare(`INSERT OR IGNORE INTO shipsite_credit_ledger (id, user_sub, delta, reason, created_at) VALUES (?, ?, ?, 'stripe_refund', ?)`).bind(`stripe_refund:${orderId}`, orderRow.buyer_sub, -credits, now),
      );
    }
    await db.batch(stmts);
    return { received: true };
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted" || event.type === "customer.subscription.created") {
    const subId = String(obj.id || "");
    const status = event.type === "customer.subscription.deleted" ? "canceled" : String(obj.status || (event.type === "customer.subscription.deleted" ? "canceled" : "active"));
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'subscription', ?, ?)`).bind(event.id, subId, now),
      db.prepare(`UPDATE shipsite_stripe_orders SET status = CASE WHEN status = 'refunded' THEN 'refunded' WHEN ? = 'canceled' THEN 'canceled' ELSE status END, subscription_id = ?, updated_at = ? WHERE subscription_id = ?`).bind(status, subId, now, subId),
    ]);
    return { received: true };
  }

  // Unrelated notification: acknowledge without business side effects.
  await db.prepare(`INSERT OR IGNORE INTO shipsite_stripe_events (event_id, kind, order_id, created_at) VALUES (?, 'ignored', ?, ?)`).bind(event.id, String(obj.id || ""), now).run();
  return { received: true, ignored: true };
}

// Offline-testable checkout request builder for Stripe hosted checkout.
export function buildStripeCheckoutRequest({ plan, period, interval, priceId, env, origin, orderId, customerEmail } = {}) {
  const tierId = String(plan || "");
  const tier = tierFor(tierId);
  if (!tier) return { ok: false, status: 400, error: "unknown_plan" };
  const wantedPeriod = String(period || interval || "one-time").replace("_", "-");
  if (wantedPeriod !== tier.period) return { ok: false, status: 400, error: "wrong_interval" };
  const price = priceId || env?.[`STRIPE_PRICE_${tierId.toUpperCase().replace(/-/g, "_")}`] || null;
  if (!price) return { ok: false, status: 400, error: "missing_price" };
  const projectId = expectedProjectId(env);
  const oid = orderId || `ord_${crypto.randomUUID().replace(/-/g, "")}`;
  const metadata = {
    shipsite_project_id: projectId,
    order_id: oid,
    shipsite_tier_id: tierId,
  };
  const body = new URLSearchParams();
  body.set("mode", "payment");
  body.set("line_items[0][price]", String(price));
  body.set("line_items[0][quantity]", "1");
  body.set("client_reference_id", oid);
  for (const [k, v] of Object.entries(metadata)) {
    body.set(`metadata[${k}]`, v);
    body.set(`payment_intent_data[metadata][${k}]`, v);
    body.set(`subscription_data[metadata][${k}]`, v);
  }
  if (customerEmail) body.set("customer_email", customerEmail);
  body.set("success_url", `${origin}/api/pay/return?session_id={CHECKOUT_SESSION_ID}`);
  body.set("cancel_url", `${origin}/pricing/`);
  return { ok: true, oid, metadata, body, tier };
}

const LEGACY_TIER_IDS = { "single-score": "single-3", "starter": "starter-15", "plus": "plus-40", "max": "max-100" };

function tierFor(id) {
  return STRIPE_TIERS[id] || STRIPE_TIERS[LEGACY_TIER_IDS[id]] || null;
}
