#!/usr/bin/env bash
# =====================================================================================================================
# LOS old MongoDB Atlas database (applications from before the move to the own MongoDB): FULL export, checked.
# Owner's decision 11 (18 Dec 2026): first a full export/backup, then make it read-only. NEVER delete it.
# This script only READS Atlas. Read-only is done afterwards in the Atlas web UI (deploy/atlas/README.md).
#
#   1. Put the connection string in a root-only file (never on the command line, never printed):
#        sudo install -m 600 -o root -g root /dev/null /root/.los-atlas.env
#        sudo nano /root/.los-atlas.env      ->   ATLAS_URI=mongodb+srv://<user>:<password>@<cluster>/<db>
#   2. sudo bash deploy/atlas/atlas-export.sh            -> /var/backups/correm-los/atlas/atlas-<UTC>.archive.gz (+ .sha256)
# The server's outbound IP must be in the Atlas project's IP access list. Uses the mongo:7.0 image's tools (nothing is
# installed). Prints only file names, sizes, collection counts and the sha256.
# =====================================================================================================================
set -Eeuo pipefail
umask 077
trap 'echo "atlas-export: failed at line $LINENO" >&2; exit 1' ERR

ENV_FILE="${ATLAS_ENV_FILE:-/root/.los-atlas.env}"
OUT_DIR="${ATLAS_BACKUP_DIR:-/var/backups/correm-los/atlas}"
IMAGE="${MONGO_TOOLS_IMAGE:-mongo:7.0}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$OUT_DIR/atlas-$STAMP.archive.gz"

[ -r "$ENV_FILE" ] || { echo "atlas-export: $ENV_FILE not readable (see step 1)" >&2; exit 1; }
[ "$(stat -c %a "$ENV_FILE")" = 600 ] || { echo "atlas-export: $ENV_FILE must be mode 600" >&2; exit 1; }
grep -q '^ATLAS_URI=mongodb' "$ENV_FILE" || { echo "atlas-export: no ATLAS_URI=mongodb... line in $ENV_FILE" >&2; exit 1; }
mkdir -p "$OUT_DIR"

echo "atlas-export: dumping (read-only) to $OUT"
docker run --rm --env-file "$ENV_FILE" "$IMAGE" sh -c 'mongodump --quiet --uri "$ATLAS_URI" --archive --gzip' > "$OUT.part" </dev/null
mv "$OUT.part" "$OUT"
[ -s "$OUT" ] || { echo "atlas-export: empty archive" >&2; exit 1; }

# mongodump exited 0 (set -e); with --archive --gzip the whole archive is one gzip stream: check it is complete.
# The full check is a test restore (README step 1b).
gzip -t "$OUT" || { echo "atlas-export: the archive is damaged" >&2; exit 1; }
sha256sum "$OUT" | tee "$OUT.sha256"
echo "atlas-export: $(stat -c %s "$OUT") bytes"

# Counts per collection straight from Atlas (numbers only), for the read-only step's before/after check.
docker run --rm --env-file "$ENV_FILE" "$IMAGE" sh -c 'mongosh --quiet "$ATLAS_URI" --eval "
  db.getCollectionNames().sort().forEach(c => print(c + \": \" + db.getCollection(c).estimatedDocumentCount()))"' </dev/null | tee "$OUT.counts"
echo "atlas-export: done. Keep $OUT (+ .sha256, .counts). Next: deploy/atlas/README.md step 2-3 (owner checks counts, then read-only)."
