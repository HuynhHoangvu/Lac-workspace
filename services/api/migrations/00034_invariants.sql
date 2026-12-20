-- +goose Up
-- Implicit invariants turned into database constraints, so they hold no matter which code path
-- (or future developer, or manual SQL) writes the row. Each is NOT VALID: enforced for every new
-- or changed row, without scanning (and possibly rejecting) existing data at deploy time.
-- After checking old rows, run:  ALTER TABLE <t> VALIDATE CONSTRAINT <name>;

-- A booking must have positive duration (zero-length = empty range, invisible to the overlap guard).
ALTER TABLE room_bookings ADD CONSTRAINT room_bookings_positive_duration CHECK (end_time > start_time) NOT VALID;

-- A digital signature is all-or-nothing: flag, signer and time agree.
ALTER TABLE archive_records ADD CONSTRAINT archive_signature_consistent
    CHECK (has_digital_signature = (signed_by IS NOT NULL AND signed_at IS NOT NULL)) NOT VALID;

-- An incident leaves pending_approval only by someone approving it, and that person is recorded.
ALTER TABLE logistics_incidents ADD CONSTRAINT logistics_incident_approved_by
    CHECK (status = 'pending_approval' OR approved_by IS NOT NULL) NOT VALID;

-- A hub never holds more pallets than its capacity.
ALTER TABLE logistics_hubs ADD CONSTRAINT logistics_hub_within_capacity CHECK (used_pallets <= capacity_pallets) NOT VALID;

-- +goose Down
ALTER TABLE logistics_hubs DROP CONSTRAINT logistics_hub_within_capacity;
ALTER TABLE logistics_incidents DROP CONSTRAINT logistics_incident_approved_by;
ALTER TABLE archive_records DROP CONSTRAINT archive_signature_consistent;
ALTER TABLE room_bookings DROP CONSTRAINT room_bookings_positive_duration;
