CREATE TABLE IF NOT EXISTS shipsite_stripe_events (
  event_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  order_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_stripe_orders (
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
);
