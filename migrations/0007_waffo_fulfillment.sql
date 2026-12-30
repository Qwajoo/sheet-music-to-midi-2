-- Waffo one-time pack fulfillment: extend the commerce tables.
-- orders gains the checkout bindings (plan_id mirrors plan for the contract
-- shape, amount/currency are the approved checkout amounts, store/mode/project
-- pin the order to this site's Waffo store and environment, session_id is the
-- provider checkout session, account_id/buyer_email the buyer binding).
ALTER TABLE orders ADD COLUMN plan_id TEXT;
ALTER TABLE orders ADD COLUMN amount_cents INTEGER;
ALTER TABLE orders ADD COLUMN currency TEXT;
ALTER TABLE orders ADD COLUMN mode TEXT;
ALTER TABLE orders ADD COLUMN project_id TEXT;
ALTER TABLE orders ADD COLUMN store_id TEXT;
ALTER TABLE orders ADD COLUMN buyer_email TEXT;
ALTER TABLE orders ADD COLUMN account_id TEXT;
ALTER TABLE orders ADD COLUMN session_id TEXT;
ALTER TABLE orders ADD COLUMN granted_at TEXT;
ALTER TABLE orders ADD COLUMN updated_at TEXT;
-- credits become idempotent per order: one credit row per paid order.
ALTER TABLE shipsite_credits ADD COLUMN order_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_shipsite_credits_order ON shipsite_credits (order_id) WHERE order_id IS NOT NULL;
