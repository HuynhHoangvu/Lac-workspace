-- +goose Up
-- Smart Docs + Wiki (blueprint §13-16). The source of truth for a document's
-- body is its Yjs state (document_versions.ydoc_state); content_text is a
-- flattened copy kept only for full-text search.

CREATE TABLE wiki_spaces (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    icon        TEXT,
    created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_wiki_spaces_tenant ON wiki_spaces(tenant_id);

CREATE TABLE documents (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    wiki_space_id TEXT REFERENCES wiki_spaces(id) ON DELETE SET NULL,
    parent_id     TEXT REFERENCES documents(id) ON DELETE CASCADE,
    title         TEXT NOT NULL DEFAULT 'Untitled',
    icon          TEXT,
    visibility    TEXT NOT NULL DEFAULT 'workspace'
                    CHECK (visibility IN ('workspace', 'private')),
    content_text  TEXT NOT NULL DEFAULT '',
    created_by    TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    archived_at   TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    tsv           tsvector GENERATED ALWAYS AS (
                     setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                     setweight(to_tsvector('simple', coalesce(content_text, '')), 'B')
                  ) STORED
);
CREATE INDEX idx_documents_tenant ON documents(tenant_id);
CREATE INDEX idx_documents_parent ON documents(parent_id);
CREATE INDEX idx_documents_space ON documents(wiki_space_id);
CREATE INDEX idx_documents_tsv ON documents USING GIN (tsv);

CREATE TABLE document_versions (
    id           TEXT PRIMARY KEY,
    document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tenant_id    TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    ydoc_state   BYTEA NOT NULL,
    saved_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_document_versions_doc ON document_versions(document_id, created_at DESC);

CREATE TABLE page_links (
    source_document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    target_document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    tenant_id          TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    PRIMARY KEY (source_document_id, target_document_id)
);

-- +goose Down
DROP TABLE page_links;
DROP TABLE document_versions;
DROP TABLE documents;
DROP TABLE wiki_spaces;
