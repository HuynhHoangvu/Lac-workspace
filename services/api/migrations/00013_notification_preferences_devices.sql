-- +goose Up
-- Per-workspace notification preferences and mobile push device registry.

CREATE TABLE notification_preferences (
    tenant_id       TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    in_app_messages BOOLEAN NOT NULL DEFAULT true,
    push_messages   BOOLEAN NOT NULL DEFAULT true,
    email_digest    TEXT NOT NULL DEFAULT 'none' CHECK (email_digest IN ('none', 'daily', 'weekly')),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE push_devices (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform     TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
    provider     TEXT NOT NULL CHECK (provider IN ('apns', 'fcm', 'webpush')),
    push_token   TEXT NOT NULL UNIQUE,
    device_label TEXT NOT NULL DEFAULT '',
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at   TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_push_devices_user ON push_devices(user_id, created_at DESC);

-- +goose Down
DROP TABLE push_devices;
DROP TABLE notification_preferences;
