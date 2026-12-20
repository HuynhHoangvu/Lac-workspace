-- +goose Up
-- Admin Console (docs/ADMIN_CONSOLE.md): per-tenant settings for company info,
-- product toggles and security policy, plus a 'suspended' membership state.

CREATE TABLE tenant_settings (
    tenant_id   TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    company     JSONB NOT NULL DEFAULT '{}',
    products    JSONB NOT NULL DEFAULT '{}',
    security    JSONB NOT NULL DEFAULT '{}',
    updated_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE memberships DROP CONSTRAINT memberships_status_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_status_check
    CHECK (status IN ('active', 'invited', 'removed', 'suspended'));

CREATE INDEX idx_audit_tenant_action ON audit_logs(tenant_id, action, created_at DESC);

-- +goose Down
DROP INDEX idx_audit_tenant_action;
UPDATE memberships SET status = 'removed' WHERE status = 'suspended';
ALTER TABLE memberships DROP CONSTRAINT memberships_status_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_status_check
    CHECK (status IN ('active', 'invited', 'removed'));
DROP TABLE tenant_settings;
