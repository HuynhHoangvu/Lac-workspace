-- +goose Up
-- Projects are seen only by the people in them (owner, members, workspace admins), and a task
-- can be split into sub-tasks one level deep.
CREATE TABLE meegle_project_members (
    project_id TEXT NOT NULL REFERENCES meegle_projects(id) ON DELETE CASCADE,
    tenant_id  TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, user_id)
);
CREATE INDEX idx_meegle_members_user ON meegle_project_members(tenant_id, user_id);

-- Everyone who already works on a project keeps seeing it.
INSERT INTO meegle_project_members (project_id, tenant_id, user_id)
SELECT DISTINCT t.project_id, t.tenant_id, u
  FROM meegle_tasks t, LATERAL (VALUES (t.assignee_id), (t.reporter_id)) AS v(u)
 WHERE u IS NOT NULL AND u <> ''
ON CONFLICT DO NOTHING;

ALTER TABLE meegle_tasks ADD COLUMN parent_task_id TEXT REFERENCES meegle_tasks(id) ON DELETE CASCADE;
CREATE INDEX idx_meegle_tasks_parent ON meegle_tasks(parent_task_id) WHERE parent_task_id IS NOT NULL;
CREATE INDEX idx_meegle_tasks_assignee ON meegle_tasks(tenant_id, assignee_id) WHERE assignee_id IS NOT NULL;

-- +goose StatementBegin
DO $$
BEGIN
  ALTER TABLE meegle_project_members ENABLE ROW LEVEL SECURITY;
  ALTER TABLE meegle_project_members FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON meegle_project_members
    USING (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true))
    WITH CHECK (coalesce(current_setting('app.tenant_id', true), '') = '' OR tenant_id = current_setting('app.tenant_id', true));
END $$;
-- +goose StatementEnd

-- +goose Down
DROP INDEX idx_meegle_tasks_assignee;
DROP INDEX idx_meegle_tasks_parent;
ALTER TABLE meegle_tasks DROP COLUMN parent_task_id;
DROP TABLE meegle_project_members;
