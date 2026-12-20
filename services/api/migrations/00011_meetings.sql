-- +goose Up
-- Meetings (blueprint §7, §8). A meeting maps 1:1 to a LiveKit room named
-- after the meeting id — no separate room table needed.

CREATE TABLE meetings (
    id          TEXT PRIMARY KEY,
    tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    created_by  TEXT NOT NULL REFERENCES users(id) ON DELETE SET NULL,
    title       TEXT NOT NULL DEFAULT 'Meeting',
    room_name   TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('SCHEDULED', 'ACTIVE', 'ENDED')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at    TIMESTAMPTZ
);
CREATE INDEX idx_meetings_tenant ON meetings(tenant_id, created_at DESC);
CREATE UNIQUE INDEX idx_meetings_room ON meetings(room_name);

-- +goose Down
DROP TABLE meetings;
