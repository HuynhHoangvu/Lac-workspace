-- +goose Up
-- 00026_drive.sql
-- LẠC Drive: hierarchical folders and file organization per tenant.

CREATE TABLE IF NOT EXISTS drive_folders (
    id         TEXT PRIMARY KEY,
    tenant_id  TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    parent_id  TEXT REFERENCES drive_folders(id) ON DELETE CASCADE,
    owner_id   TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    name       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_drive_folders_tenant_parent
    ON drive_folders(tenant_id, parent_id);

ALTER TABLE files
    ADD COLUMN IF NOT EXISTS folder_id TEXT REFERENCES drive_folders(id) ON DELETE CASCADE;

ALTER TABLE files
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_files_tenant_folder
    ON files(tenant_id, folder_id);

-- +goose Down
DROP INDEX IF EXISTS idx_files_tenant_folder;
ALTER TABLE files DROP COLUMN IF EXISTS updated_at;
ALTER TABLE files DROP COLUMN IF EXISTS folder_id;
DROP TABLE IF EXISTS drive_folders;
