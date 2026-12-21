-- +goose Up
-- Who leads a department, who is HR, and approvals that go through several steps.

ALTER TABLE department_members ADD COLUMN role TEXT NOT NULL DEFAULT 'MEMBER'
    CHECK (role IN ('HEAD', 'DEPUTY', 'MEMBER'));
CREATE INDEX idx_department_members_user ON department_members(tenant_id, user_id);

-- HR sits beside the company role: it opens attendance and leave, never settings.
ALTER TABLE memberships ADD COLUMN is_hr BOOLEAN NOT NULL DEFAULT false;

-- steps: [{"type":"manager|hr|admin|users","user_ids":[],"when":{"field":"amount","min":5000000}}]
-- An empty list keeps the old single-step behaviour of approver_type / approver_ids.
ALTER TABLE approval_definitions ADD COLUMN steps JSONB NOT NULL DEFAULT '[]';
ALTER TABLE approval_definitions ADD COLUMN kind TEXT NOT NULL DEFAULT '' CHECK (kind IN ('', 'leave'));
UPDATE approval_definitions SET kind = 'leave'
    WHERE name = 'Xin nghỉ phép' AND form_schema @> '[{"id":"start_date"},{"id":"end_date"}]';

-- The people of each step, fixed when the request is sent: [["user1"],["user2","user3"]]
ALTER TABLE approval_requests ADD COLUMN step_approvers JSONB NOT NULL DEFAULT '[]';

-- Templates that went to "the admins" now go to the sender's head first (admins when there is none).
UPDATE approval_definitions SET steps = '[{"type":"manager"}]'
    WHERE approver_type IN ('admin', 'manager') AND approver_ids = '{}';
UPDATE approval_definitions SET steps = jsonb_build_array(jsonb_build_object('type', 'users', 'user_ids', to_jsonb(approver_ids)))
    WHERE approver_ids <> '{}';
UPDATE approval_requests r SET step_approvers = jsonb_build_array(COALESCE(
    (SELECT to_jsonb(d.approver_ids) FROM approval_definitions d WHERE d.id = r.definition_id AND d.approver_ids <> '{}'),
    (SELECT jsonb_agg(m.user_id) FROM memberships m WHERE m.tenant_id = r.tenant_id AND m.status = 'active'
        AND m.role IN ('OWNER', 'ADMIN') AND m.user_id <> r.applicant_id),
    '[]'));

CREATE TABLE approval_delegations (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    delegate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    from_date   DATE NOT NULL,
    to_date     DATE NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (to_date >= from_date AND delegate_id <> user_id)
);
CREATE INDEX idx_approval_delegations ON approval_delegations(tenant_id, delegate_id, to_date);

-- +goose Down
DROP TABLE approval_delegations;
ALTER TABLE approval_requests DROP COLUMN step_approvers;
ALTER TABLE approval_definitions DROP COLUMN kind;
ALTER TABLE approval_definitions DROP COLUMN steps;
ALTER TABLE memberships DROP COLUMN is_hr;
DROP INDEX idx_department_members_user;
ALTER TABLE department_members DROP COLUMN role;
