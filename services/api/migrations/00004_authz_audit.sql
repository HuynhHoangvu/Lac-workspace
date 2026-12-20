-- +goose Up
-- Resource-level permission overrides (blueprint §10) and the audit log
-- (blueprint §38). Role -> default action mapping lives in code; this table
-- only stores explicit allow/deny grants on specific resources.

CREATE TABLE resource_permissions (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    subject_type  TEXT NOT NULL CHECK (subject_type IN ('user', 'department', 'role')),
    subject_id    TEXT NOT NULL,                 -- user id / department id / role name
    resource_type TEXT NOT NULL,                 -- 'document', 'channel', 'base', ...
    resource_id   TEXT NOT NULL,
    action        TEXT NOT NULL,                 -- 'read', 'write', 'share', 'delete', '*'
    effect        TEXT NOT NULL CHECK (effect IN ('allow', 'deny')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, subject_type, subject_id, resource_type, resource_id, action)
);
CREATE INDEX idx_resperm_lookup
    ON resource_permissions(tenant_id, resource_type, resource_id);

CREATE TABLE audit_logs (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT REFERENCES tenants(id) ON DELETE SET NULL,
    actor_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
    action        TEXT NOT NULL,                 -- 'user.login', 'membership.role_changed', ...
    resource_type TEXT,
    resource_id   TEXT,
    metadata      JSONB NOT NULL DEFAULT '{}',
    ip            TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_tenant_time ON audit_logs(tenant_id, created_at DESC);

-- +goose Down
DROP TABLE audit_logs;
DROP TABLE resource_permissions;
