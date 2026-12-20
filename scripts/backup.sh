#!/bin/sh
# Back up the Postgres database to an encrypted, compressed file.
#   DATABASE_URL        owner/read connection string (required)
#   BACKUP_DIR          output directory (default ./backups)
#   BACKUP_PASSPHRASE   if set, the dump is encrypted with AES-256 (openssl); keep it somewhere safe
#   BACKUP_KEEP         number of newest local backups to keep (default 14)
#   API_ENV=production  refuses to run without BACKUP_PASSPHRASE (no plaintext dump in production)
#   BACKUP_S3_URI       optional, e.g. s3://my-bucket/lark. Uploads the dump and its .sha256 with the aws CLI
#                       (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY; BACKUP_S3_ENDPOINT for R2/MinIO).
#                       Use a bucket in another region and a lifecycle rule for remote retention.
# Restore: scripts/restore.sh <file>
set -eu
: "${DATABASE_URL:?DATABASE_URL is required}"
if [ "${API_ENV:-}" = "production" ] && [ -z "${BACKUP_PASSPHRASE:-}" ]; then
  echo "BACKUP_PASSPHRASE is required when API_ENV=production" >&2
  exit 1
fi
DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT="$DIR/lark_$STAMP.dump"
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" > "$OUT.tmp"
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass env:BACKUP_PASSPHRASE -in "$OUT.tmp" -out "$OUT.enc"
  rm -f "$OUT.tmp"
  OUT="$OUT.enc"
else
  mv "$OUT.tmp" "$OUT"
fi
# checksum so a copied file can be verified (CLAUDE.md rule: check after copying)
( cd "$DIR" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256" )
# off-site copy; a failed upload fails the whole run so the scheduler/alerting sees it
if [ -n "${BACKUP_S3_URI:-}" ]; then
  EP=""; [ -n "${BACKUP_S3_ENDPOINT:-}" ] && EP="--endpoint-url $BACKUP_S3_ENDPOINT"
  # shellcheck disable=SC2086
  aws $EP s3 cp "$OUT" "${BACKUP_S3_URI%/}/$(basename "$OUT")" --only-show-errors
  # shellcheck disable=SC2086
  aws $EP s3 cp "$OUT.sha256" "${BACKUP_S3_URI%/}/$(basename "$OUT").sha256" --only-show-errors
fi
# keep only the newest N backups
KEEP="${BACKUP_KEEP:-14}"
ls -1t "$DIR"/lark_*.dump* 2>/dev/null | grep -v '\.sha256$' | tail -n +"$((KEEP + 1))" | while read -r f; do rm -f "$f" "$f.sha256"; done
echo "$OUT"
