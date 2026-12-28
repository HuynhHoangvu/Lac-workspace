-- +goose Up
-- A meeting is a calendar event: it may hold one room booking (moved with the event) and may be
-- open to the whole company.
ALTER TABLE calendar_events ADD COLUMN company_wide BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE room_bookings ADD COLUMN event_id TEXT REFERENCES calendar_events(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX room_bookings_event ON room_bookings(event_id) WHERE event_id IS NOT NULL;

-- +goose Down
DROP INDEX room_bookings_event;
ALTER TABLE room_bookings DROP COLUMN event_id;
ALTER TABLE calendar_events DROP COLUMN company_wide;
