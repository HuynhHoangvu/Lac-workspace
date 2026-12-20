#!/bin/sh
# Restore a backup made by backup.sh into TARGET_DATABASE_URL (must be an EMPTY or disposable database).
#   TARGET_DATABASE_URL  required
#   BACKUP_PASSPHRASE    required when the file ends in .enc
set -eu
FILE="${1:?usage: restore.sh <backup file>}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}"
if [ -f "$FILE.sha256" ]; then ( cd "$(dirname "$FILE")" && sha256sum -c "$(basename "$FILE").sha256" ); fi
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
case "$FILE" in
  *.enc) openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$FILE" -out "$TMP" ;;
  *) cp "$FILE" "$TMP" ;;
esac
pg_restore --no-owner --no-privileges --exit-on-error -d "$TARGET_DATABASE_URL" "$TMP"
echo "restored $FILE"
