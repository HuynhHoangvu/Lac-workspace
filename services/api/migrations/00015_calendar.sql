-- +goose Up
-- Calendar (docs/CALENDAR.md): events with optional recurrence, attendees
-- with RSVP, reminders and an optional linked video meeting.

CREATE TABLE calendar_events (
    id            TEXT PRIMARY KEY,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    organizer_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    location      TEXT NOT NULL DEFAULT '',
    start_at      TIMESTAMPTZ NOT NULL,
    end_at        TIMESTAMPTZ NOT NULL,
    all_day       BOOLEAN NOT NULL DEFAULT false,
    timezone      TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    recurrence    JSONB,                          -- null = one-off
    exdates       TIMESTAMPTZ[] NOT NULL DEFAULT '{}', -- deleted occurrence starts
    visibility    TEXT NOT NULL DEFAULT 'default' CHECK (visibility IN ('default', 'private')),
    meeting_id    TEXT REFERENCES meetings(id) ON DELETE SET NULL,
    reminders     INT[] NOT NULL DEFAULT '{}',    -- minutes before start
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_at > start_at)
);
-- Range scans: one-off events by time; recurring series are few and always scanned.
CREATE INDEX idx_calendar_events_range ON calendar_events(tenant_id, start_at, end_at) WHERE recurrence IS NULL;
CREATE INDEX idx_calendar_events_recurring ON calendar_events(tenant_id) WHERE recurrence IS NOT NULL;

CREATE TABLE calendar_attendees (
    event_id      TEXT NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    rsvp          TEXT NOT NULL DEFAULT 'needs_action'
                    CHECK (rsvp IN ('needs_action', 'accepted', 'tentative', 'declined')),
    is_organizer  BOOLEAN NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (event_id, user_id)
);
CREATE INDEX idx_calendar_attendees_user ON calendar_attendees(tenant_id, user_id);

-- +goose Down
DROP TABLE calendar_attendees;
DROP TABLE calendar_events;
