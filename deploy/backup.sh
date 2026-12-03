#!/usr/bin/env bash
# LOS backup: mongodump of the whole database (applications, orgs, OTP state, GridFS documents) from the running
# correm-los stack into a dated, gzipped archive. Run before every deploy, and on a schedule.
#
#   sudo bash deploy/backup.sh              -> /var/backups/correm-los/los-<UTC time>.archive.gz
#   BACKUP_DIR=/somewhere sudo bash deploy/backup.sh
#
# The credentials are read inside the container from its own environment (mongo.env): they never appear on the
# host's command line, in this script's output or in a log.
#
# Restore (stops nothing by itself; stop los-app first so no writes land during the restore):
#   docker compose -p correm-los stop los-app
#   gunzip -c <file> | docker compose -p correm-los exec -T los-mongo sh -c \
#     'mongorestore --archive --drop -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin'
#   docker compose -p correm-los start los-app
# Never restore an old backup after real use without deciding what to do with the newer data.
set -Eeuo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/correm-los}"
KEEP="${KEEP_BACKUPS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/los-$STAMP.archive.gz"

umask 077
mkdir -p "$BACKUP_DIR"

docker compose -p correm-los exec -T los-mongo sh -c \
  'mongodump --quiet --archive --gzip -u "$MONGO_INITDB_ROOT_USERNAME" -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
  > "$OUT.part"
mv "$OUT.part" "$OUT"

SIZE="$(stat -c %s "$OUT")"
[ "$SIZE" -gt 0 ] || { echo "ERROR: empty backup $OUT" >&2; exit 1; }
echo "Backup: $OUT ($SIZE bytes)"

# Keep the newest $KEEP archives.
ls -1t "$BACKUP_DIR"/los-*.archive.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | xargs -r rm -f --
