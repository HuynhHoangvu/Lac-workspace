-- +goose Up
-- Soft lock for slides: who is editing a slide right now. The lock lapses on its own when the
-- editor stops sending heartbeats, so a closed tab never keeps a slide locked.
ALTER TABLE slides ADD COLUMN editing_by TEXT, ADD COLUMN editing_until TIMESTAMPTZ;

-- +goose Down
ALTER TABLE slides DROP COLUMN editing_by, DROP COLUMN editing_until;
