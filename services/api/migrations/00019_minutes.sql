-- +goose Up
-- Meeting minutes & AI smart notes module.

CREATE TABLE meeting_minutes (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    creator_id TEXT NOT NULL,
    meeting_id TEXT,
    title TEXT NOT NULL,
    recording_url TEXT NOT NULL DEFAULT '',
    duration_seconds INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ready',
    summary TEXT NOT NULL DEFAULT '',
    key_points JSONB NOT NULL DEFAULT '[]'::jsonb,
    action_items JSONB NOT NULL DEFAULT '[]'::jsonb,
    transcript JSONB NOT NULL DEFAULT '[]'::jsonb,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_meeting_minutes_tenant_created ON meeting_minutes(tenant_id, created_at DESC);
CREATE INDEX idx_meeting_minutes_tenant_meeting ON meeting_minutes(tenant_id, meeting_id);

-- +goose Down
DROP TABLE IF EXISTS meeting_minutes;
