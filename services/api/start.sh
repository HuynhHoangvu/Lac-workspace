#!/bin/sh
# Container start: migrate as the owner, optionally load demo accounts, set the app role's
# password, then run the API as the least-privilege role (DATABASE_URL).
set -e
OWNER_URL="${MIGRATE_DATABASE_URL:-$DATABASE_URL}"
goose -dir /migrations postgres "$OWNER_URL" up
if [ "$DEMO_SEED" = "true" ]; then
  goose -dir /demo -table goose_demo_version postgres "$OWNER_URL" up
fi
if [ -n "$APP_DB_PASSWORD" ]; then
  # stdin + psql variable (psql does not interpolate -c) so the password is quoted correctly.
  echo "ALTER ROLE lark_app LOGIN PASSWORD :'pw'" | psql "$OWNER_URL" -v ON_ERROR_STOP=1 -v pw="$APP_DB_PASSWORD"
fi
exec /usr/local/bin/api
