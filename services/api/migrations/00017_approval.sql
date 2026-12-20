-- +goose Up
-- Approval: Lark Approval engine. Manages approval templates (definitions),
-- submitted requests, dynamic form payloads, and sequential action timelines.

CREATE TABLE approval_definitions (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    icon          TEXT NOT NULL DEFAULT 'document',
    group_name    TEXT NOT NULL DEFAULT 'Chung',
    form_schema   JSONB NOT NULL DEFAULT '[]',
    approver_type TEXT NOT NULL DEFAULT 'admin'
                  CHECK (approver_type IN ('admin', 'manager', 'specific_users')),
    approver_ids  TEXT[] NOT NULL DEFAULT '{}',
    active        BOOLEAN NOT NULL DEFAULT true,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_approval_definitions_tenant ON approval_definitions(tenant_id);

CREATE TABLE approval_requests (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    definition_id TEXT NOT NULL REFERENCES approval_definitions(id) ON DELETE CASCADE,
    applicant_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    form_data     JSONB NOT NULL DEFAULT '{}',
    status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    current_step  INT NOT NULL DEFAULT 1,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_approval_requests_tenant ON approval_requests(tenant_id, created_at DESC);
CREATE INDEX idx_approval_requests_applicant ON approval_requests(tenant_id, applicant_id, created_at DESC);
CREATE INDEX idx_approval_requests_status ON approval_requests(tenant_id, status);

CREATE TABLE approval_timeline (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    request_id  TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
    actor_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action      TEXT NOT NULL CHECK (action IN ('submit', 'approve', 'reject', 'cancel', 'comment')),
    comment     TEXT NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_approval_timeline_request ON approval_timeline(request_id, created_at ASC);

-- +goose Down
DROP TABLE approval_timeline;
DROP TABLE approval_requests;
DROP TABLE approval_definitions;
