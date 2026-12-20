-- +goose Up
-- Billing: one subscription row per tenant (created lazily) and seat purchase orders.
-- Orders stay pending_payment until a payment gateway confirms them (not wired yet).
CREATE TABLE billing_subscriptions (
    tenant_id         TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    plan_code         TEXT NOT NULL DEFAULT 'lac_enterprise',
    seats_purchased   INT  NOT NULL DEFAULT 10 CHECK (seats_purchased >= 1),
    price_per_seat    BIGINT NOT NULL DEFAULT 80000 CHECK (price_per_seat >= 0),
    storage_limit_gb  INT  NOT NULL DEFAULT 100 CHECK (storage_limit_gb >= 1),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE billing_orders (
    id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    seats       INT  NOT NULL CHECK (seats BETWEEN 1 AND 1000),
    amount_vnd  BIGINT NOT NULL CHECK (amount_vnd >= 0),
    status      TEXT NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment','paid','cancelled')),
    created_by  TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_billing_orders_tenant ON billing_orders(tenant_id, created_at DESC);

-- +goose StatementBegin
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['billing_orders']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
      WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))$p$, t);
  END LOOP;
END $$;
-- +goose StatementEnd
ALTER TABLE billing_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON billing_subscriptions
  USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true));

-- +goose Down
DROP TABLE billing_orders;
DROP TABLE billing_subscriptions;
