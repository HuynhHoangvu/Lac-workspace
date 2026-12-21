-- +goose Up
-- Attendance reads approved leave from definitions of kind 'leave'. Migration 37 only tagged the
-- template named exactly "Xin nghỉ phép", so a leave form under any other name (seeded or made
-- by an admin) never reached the sheet. A form with a leave type and start and end dates is a
-- leave form (a business trip has dates too, but no leave type).
UPDATE approval_definitions SET kind = 'leave'
 WHERE kind = '' AND form_schema @> '[{"id":"leave_type"},{"id":"start_date"},{"id":"end_date"}]';

-- +goose Down
-- Not reversible: the rows tagged here cannot be told from the ones tagged by migration 37.
SELECT 1;
