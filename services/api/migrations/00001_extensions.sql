-- +goose Up
-- Base extensions. Primary keys are application-generated ULID strings
-- (see shared/id), so we only need pgcrypto for incidental hashing helpers
-- and citext for case-insensitive email columns.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- +goose Down
DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS pgcrypto;
