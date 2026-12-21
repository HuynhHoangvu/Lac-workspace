-- +goose Up
-- How each step decides ("any": one approver is enough, "all": every approver must agree),
-- fixed when the request is sent, and who has agreed so far at each step.
ALTER TABLE approval_requests ADD COLUMN step_modes JSONB NOT NULL DEFAULT '[]';

CREATE TABLE approval_votes (
    request_id TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
    tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    step       INT NOT NULL,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (request_id, step, user_id)
);

-- +goose StatementBegin
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['approval_votes', 'approval_delegations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
      WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))$p$, t);
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP POLICY IF EXISTS tenant_isolation ON approval_delegations;
ALTER TABLE approval_delegations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE approval_delegations DISABLE ROW LEVEL SECURITY;
DROP TABLE approval_votes;
ALTER TABLE approval_requests DROP COLUMN step_modes;
