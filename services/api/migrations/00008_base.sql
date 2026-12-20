-- +goose Up
-- Smart Base / Bitable (blueprint §17-19). A base holds tables; a table has
-- dynamic fields and records. Record cell values live in one JSONB column keyed
-- by field id. View filter/sort/group config is stored inline as JSONB on the
-- view row (ADR 0006) rather than in separate tables.

CREATE TABLE bases (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    icon        TEXT,
    created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_bases_tenant ON bases(tenant_id);

CREATE TABLE tables (
    id          TEXT PRIMARY KEY,
    base_id     TEXT NOT NULL REFERENCES bases(id) ON DELETE CASCADE,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    position    DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tables_base ON tables(base_id);

CREATE TABLE fields (
    id            TEXT PRIMARY KEY,
    table_id      TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    type          TEXT NOT NULL CHECK (type IN (
                    'TEXT','LONG_TEXT','NUMBER','BOOLEAN','DATE','DATETIME',
                    'SINGLE_SELECT','MULTI_SELECT','USER','USERS','URL','EMAIL','PHONE')),
    config        JSONB NOT NULL DEFAULT '{}',   -- e.g. { "options": [{id,name,color}] }
    position      DOUBLE PRECISION NOT NULL DEFAULT 0,
    is_primary    BOOLEAN NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_fields_table ON fields(table_id);

CREATE TABLE records (
    id          TEXT PRIMARY KEY,
    table_id    TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    data        JSONB NOT NULL DEFAULT '{}',     -- { "<field_id>": <value> }
    position    DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_records_table ON records(table_id, position);
CREATE INDEX idx_records_data ON records USING GIN (data);

CREATE TABLE views (
    id          TEXT PRIMARY KEY,
    table_id    TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    type        TEXT NOT NULL CHECK (type IN ('GRID','KANBAN')),
    config      JSONB NOT NULL DEFAULT '{}',
    -- config shape:
    --   filters: [{ field_id, op, value }]
    --   sorts:   [{ field_id, direction }]      direction = asc|desc
    --   group_by_field_id: <field_id>           (KANBAN)
    --   hidden_field_ids: [<field_id>]
    position    DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_views_table ON views(table_id);

-- +goose Down
DROP TABLE views;
DROP TABLE records;
DROP TABLE fields;
DROP TABLE tables;
DROP TABLE bases;
