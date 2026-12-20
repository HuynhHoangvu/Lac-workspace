-- +goose Up
-- Forms and responses module for surveys, registrations, and data collection.

CREATE TABLE forms (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    schema JSONB NOT NULL DEFAULT '[]'::jsonb,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'published',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_forms_tenant_status ON forms(tenant_id, status);
CREATE INDEX idx_forms_tenant_created ON forms(tenant_id, created_at DESC);

CREATE TABLE form_responses (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    form_id TEXT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
    respondent_id TEXT,
    respondent_name TEXT NOT NULL DEFAULT '',
    respondent_email TEXT NOT NULL DEFAULT '',
    answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_form_responses_tenant_form ON form_responses(tenant_id, form_id, created_at DESC);

-- +goose Down
DROP TABLE IF EXISTS form_responses;
DROP TABLE IF EXISTS forms;
