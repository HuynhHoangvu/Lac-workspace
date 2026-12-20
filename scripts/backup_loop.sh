#!/bin/sh
# Runs backup.sh now and then every BACKUP_INTERVAL_HOURS (default 24). Used by the `backup`
# compose service. A failed run is logged and retried at the next interval.
set -u
apk add --no-cache aws-cli openssl >/dev/null
while true; do
  sh /scripts/backup.sh || echo "BACKUP FAILED" >&2
  sleep "$(( ${BACKUP_INTERVAL_HOURS:-24} * 3600 ))"
done
