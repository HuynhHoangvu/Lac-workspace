-- +goose Up
-- Mobile authentication sessions and the workspace notification inbox.

CREATE TABLE mobile_tokens (
    id                 TEXT PRIMARY KEY,
    user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    access_hash        TEXT NOT NULL UNIQUE,
    refresh_hash       TEXT NOT NULL UNIQUE,
    access_expires_at  TIMESTAMPTZ NOT NULL,
    refresh_expires_at TIMESTAMPTZ NOT NULL,
    device_label       TEXT NOT NULL DEFAULT '',
    user_agent         TEXT,
    ip                 TEXT,
    revoked_at         TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_mobile_tokens_user ON mobile_tokens(user_id, created_at DESC);
CREATE INDEX idx_mobile_tokens_access ON mobile_tokens(access_hash) WHERE revoked_at IS NULL;
CREATE INDEX idx_mobile_tokens_refresh ON mobile_tokens(refresh_hash) WHERE revoked_at IS NULL;

CREATE TABLE notifications (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_id      TEXT NOT NULL,
    type          TEXT NOT NULL,
    title         TEXT NOT NULL,
    body          TEXT NOT NULL DEFAULT '',
    resource_type TEXT,
    resource_id   TEXT,
    data          JSONB NOT NULL DEFAULT '{}',
    read_at       TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, event_id)
);
CREATE INDEX idx_notifications_inbox ON notifications(tenant_id, user_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications(tenant_id, user_id, created_at DESC)
    WHERE read_at IS NULL;

-- +goose Down
DROP TABLE notifications;
DROP TABLE mobile_tokens;
