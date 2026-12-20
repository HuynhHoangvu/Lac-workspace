-- +goose Up
-- Workspace / tenant model: tenants, memberships (user <-> tenant + role),
-- department tree, and invitations (blueprint §8, §2.1).

CREATE TABLE tenants (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    slug         TEXT NOT NULL UNIQUE,
    logo_url     TEXT,
    status       TEXT NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'suspended', 'deleted')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
    id           TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role         TEXT NOT NULL
                   CHECK (role IN ('OWNER', 'ADMIN', 'MEMBER', 'GUEST')),
    status       TEXT NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'invited', 'removed')),
    joined_at    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id)
);
CREATE INDEX idx_memberships_user ON memberships(user_id);
CREATE INDEX idx_memberships_tenant ON memberships(tenant_id);

CREATE TABLE departments (
    id           TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    parent_id    TEXT REFERENCES departments(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    path         TEXT NOT NULL DEFAULT '',       -- materialised ancestor path, '/' separated ids
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_departments_tenant ON departments(tenant_id);
CREATE INDEX idx_departments_parent ON departments(parent_id);

CREATE TABLE department_members (
    department_id TEXT NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (department_id, user_id)
);

CREATE TABLE invitations (
    id           TEXT PRIMARY KEY,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email        CITEXT NOT NULL,
    role         TEXT NOT NULL
                   CHECK (role IN ('ADMIN', 'MEMBER', 'GUEST')),
    token_hash   TEXT NOT NULL UNIQUE,
    invited_by   TEXT NOT NULL REFERENCES users(id),
    status       TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
    expires_at   TIMESTAMPTZ NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_invitations_tenant ON invitations(tenant_id);
CREATE UNIQUE INDEX idx_invitations_pending_email
    ON invitations(tenant_id, email) WHERE status = 'pending';

-- +goose Down
DROP TABLE invitations;
DROP TABLE department_members;
DROP TABLE departments;
DROP TABLE memberships;
DROP TABLE tenants;
