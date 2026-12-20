-- +goose Up
-- Double-booking guard at the database: two confirmed bookings of one room may not overlap,
-- even when two requests race past the application-level check. Back-to-back slots stay legal
-- because tstzrange is half-open [start, end).
-- Fails (loudly) if overlapping confirmed bookings already exist; cancel one of each pair first.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE room_bookings ADD CONSTRAINT room_bookings_no_overlap
    EXCLUDE USING gist (room_id WITH =, tstzrange(start_time, end_time) WITH &&) WHERE (status = 'confirmed');

-- +goose Down
ALTER TABLE room_bookings DROP CONSTRAINT room_bookings_no_overlap;
