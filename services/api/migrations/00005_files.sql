-- +goose Up
-- File objects live in object storage; this table is the metadata record and
-- the unit of access control (blueprint §21). Binary never touches Postgres.

CREATE TABLE files (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    owner_id      TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    storage_key   TEXT NOT NULL UNIQUE,          -- key within the bucket
    filename      TEXT NOT NULL,
    content_type  TEXT NOT NULL,
    size_bytes    BIGINT NOT NULL DEFAULT 0,
    status        TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'ready')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_files_tenant ON files(tenant_id);
CREATE INDEX idx_files_owner ON files(owner_id);

-- +goose Down
DROP TABLE files;
