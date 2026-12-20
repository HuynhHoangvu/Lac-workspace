-- +goose Up
-- Open Platform (blueprint §23-27): API keys, bots, and webhooks. API keys and
-- bots each own a shadow user row so they flow through the same membership /
-- authorization checks as a human; scopes add a second gate at the HTTP layer.

CREATE TABLE api_keys (
    id           TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- shadow principal
    name         TEXT NOT NULL,
    prefix       TEXT NOT NULL,                     -- first chars, shown in UI
    key_hash     TEXT NOT NULL UNIQUE,              -- sha-256 of the full key
    scopes       TEXT[] NOT NULL DEFAULT '{}',
    created_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
    last_used_at TIMESTAMPTZ,
    revoked_at   TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_api_keys_tenant ON api_keys(tenant_id);

CREATE TABLE bots (
    id           TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- shadow principal
    name         TEXT NOT NULL,
    avatar_url   TEXT,
    token_hash   TEXT NOT NULL UNIQUE,
    scopes       TEXT[] NOT NULL DEFAULT '{}',
    created_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
    revoked_at   TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_bots_tenant ON bots(tenant_id);

CREATE TABLE webhooks (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    url           TEXT NOT NULL,
    secret        TEXT NOT NULL,                    -- HMAC signing secret
    event_types   TEXT[] NOT NULL DEFAULT '{}',     -- empty = all events
    status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
    created_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_webhooks_tenant ON webhooks(tenant_id);

CREATE TABLE webhook_deliveries (
    id               TEXT PRIMARY KEY,             -- also the idempotency key
    webhook_id       TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
    tenant_id        TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    event_id         TEXT NOT NULL,
    event_type       TEXT NOT NULL,
    payload          JSONB NOT NULL,
    status           TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','delivered','failed')),
    attempt          INT NOT NULL DEFAULT 0,
    response_status  INT,
    response_body    TEXT,
    next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    delivered_at     TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_wh_deliveries_due
    ON webhook_deliveries(next_attempt_at) WHERE status = 'pending';
CREATE INDEX idx_wh_deliveries_webhook ON webhook_deliveries(webhook_id, created_at DESC);

-- +goose Down
DROP TABLE webhook_deliveries;
DROP TABLE webhooks;
DROP TABLE bots;
DROP TABLE api_keys;
