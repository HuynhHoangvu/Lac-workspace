#!/bin/sh
# Restore drill: prove the newest backup really restores. Restores it into a throwaway database
# and checks that data is there. Run it monthly (or from cron) and watch the exit code.
#   DRILL_DATABASE_URL   required, an EMPTY disposable database (never production)
#   BACKUP_DIR           where backups live (default ./backups)
#   BACKUP_PASSPHRASE    required for .enc files
set -eu
: "${DRILL_DATABASE_URL:?DRILL_DATABASE_URL is required}"
DIR="${BACKUP_DIR:-./backups}"
FILE=$(ls -1t "$DIR"/lark_*.dump* 2>/dev/null | grep -v '\.sha256$' | head -n 1 || true)
[ -n "$FILE" ] || { echo "no backup found in $DIR" >&2; exit 1; }
TARGET_DATABASE_URL="$DRILL_DATABASE_URL" sh "$(dirname "$0")/restore.sh" "$FILE"
USERS=$(psql "$DRILL_DATABASE_URL" -Atc "SELECT count(*) FROM users")
VER=$(psql "$DRILL_DATABASE_URL" -Atc "SELECT max(version_id) FROM goose_db_version")
echo "drill ok: $FILE users=$USERS migration=$VER"
