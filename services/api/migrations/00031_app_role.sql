-- +goose Up
-- Least-privilege role for the API process. Superusers bypass RLS, so production must run the
-- API as lark_app (DATABASE_URL) and keep the owner URL only for migrations (MIGRATE_DATABASE_URL).
-- The role is created NOLOGIN here; start.sh sets its password from APP_DB_PASSWORD.
-- +goose StatementBegin
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'lark_app') THEN
    CREATE ROLE lark_app NOLOGIN;
  END IF;
END $$;
-- +goose StatementEnd
GRANT USAGE ON SCHEMA public TO lark_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO lark_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO lark_app;
-- Tables created by later migrations (run by the owner) are covered automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO lark_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO lark_app;

-- +goose Down
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM lark_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM lark_app;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM lark_app;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM lark_app;
REVOKE USAGE ON SCHEMA public FROM lark_app;
