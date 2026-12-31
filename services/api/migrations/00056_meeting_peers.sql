-- +goose Up
-- Who is in a built-in video room (no LiveKit): one open tab per person, kept alive every few seconds.
ALTER TABLE meeting_people
    ADD COLUMN session TEXT,        -- the tab that is in the room; NULL when out
    ADD COLUMN seen_at TIMESTAMPTZ; -- its last sign of life

-- +goose Down
ALTER TABLE meeting_people DROP COLUMN session, DROP COLUMN seen_at;
