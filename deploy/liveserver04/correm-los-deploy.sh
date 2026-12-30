#!/usr/bin/env bash
# =====================================================================================================================
# correm-los-deploy: manual deploy / rollback of LOS on liveserver04 (suite mode). Install once (a person, owner's OK):
#   sudo install -m 755 -o root -g root deploy/liveserver04/correm-los-deploy.sh /usr/local/sbin/correm-los-deploy
#   sudo install -d -m 700 -o root -g root /var/lib/correm-los-ci /var/lib/correm-los-ci/incoming
#
# Code comes ONLY from a git bundle of refs/remotes/origin/main (like the Console and Hostinger flows; no GitHub
# access from the server, no Actions):
#   PC:     git fetch origin && git bundle create los-main-<sha7>.bundle refs/remotes/origin/main
#   upload: pscp -P 5726 <bundle> <user>@103.201.140.77:/tmp/los-main.bundle
#   server: sudo install -m 644 -o root -g root /tmp/los-main.bundle /var/lib/correm-los-ci/incoming/main.bundle
#           sudo correm-los-deploy deploy <40-hex sha>; echo "exit=$?"
#
#   correm-los-deploy deploy   <sha> [--allow-migration]   sha must be the bundle's main tip
#   correm-los-deploy rollback <sha> [--allow-migration]   any commit on the bundle's main (reuses its kept image)
#   correm-los-deploy status
#
# Steps: lock -> bundle -> migration guard (scripts/suite/ changed = exit 3 unless --allow-migration; those scripts are
# never run here, a person runs them) -> backup (deploy/backup.sh) -> build image correm-los-app:sha-<sha> (skipped if
# kept) -> recreate los-app only -> health 200 on 127.0.0.1:7176 within 180 s -> else back to the previous sha.
# Exit: 0 live · 1 failed, rolled back · 2 bad request · 3 migration needs OK · 4 refused before any change ·
#       5 failed AND rollback failed (look now) · 75 another deploy running.
# Env files (deploy/prod/*.env) are gitignored and never touched. Never `docker compose down -v`.
# =====================================================================================================================
set -Eeuo pipefail
umask 022

APP_DIR="${LOS_APP_DIR:-/opt/correm-los}"
STATE="${LOS_CI_STATE:-/var/lib/correm-los-ci}"
BUNDLE="$STATE/incoming/main.bundle"
LOG=/var/log/correm-los-deploy.log
COMPOSE=(docker compose -p correm-los -f deploy/docker-compose.suite.yml)
HEALTH_URL=http://127.0.0.1:7176/api/health
KEEP=3

MODE="${1:-}"; SHA="${2:-}"; FLAG="${3:-}"
log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG" >&2; }
die() { log "refused: $*"; exit "${2:-4}"; }

case "$MODE" in
  status)
    echo "live: $(cat "$STATE/live-sha" 2>/dev/null || echo unknown)  previous: $(cat "$STATE/prev-sha" 2>/dev/null || echo none)"
    cd "$APP_DIR" && "${COMPOSE[@]}" ps
    curl -fsS -m 5 "$HEALTH_URL" || true; echo
    exit 0 ;;
  deploy|rollback) ;;
  *) echo "usage: correm-los-deploy deploy|rollback <40-hex sha> [--allow-migration] | status" >&2; exit 2 ;;
esac
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "sha: 40 lowercase hex characters" >&2; exit 2; }
[ -z "$FLAG" ] || [ "$FLAG" = --allow-migration ] || { echo "unknown option $FLAG" >&2; exit 2; }
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 2; }

exec 9>/run/lock/correm-los-deploy.lock
flock -n 9 || { log "another LOS deploy is running"; exit 75; }
trap 'log "error at line $LINENO"; exit 1' ERR

# ── bundle (consumed by every run) ─────────────────────────────────────────────────────────────────────────────────
[ -s "$BUNDLE" ] || die "no bundle at $BUNDLE"
cd "$APP_DIR"
git bundle verify -q "$BUNDLE" >/dev/null 2>&1 || { rm -f "$BUNDLE"; die "bundle does not verify"; }
git fetch -q "$BUNDLE" "+refs/remotes/origin/main:refs/remotes/origin/main" </dev/null || { rm -f "$BUNDLE"; die "bundle has no refs/remotes/origin/main"; }
rm -f "$BUNDLE"
TIP="$(git rev-parse refs/remotes/origin/main)"
if [ "$MODE" = deploy ]; then [ "$SHA" = "$TIP" ] || die "deploy: $SHA is not main's tip ($TIP)"
else git merge-base --is-ancestor "$SHA" "$TIP" || die "rollback: $SHA is not on main"; fi

LIVE="$(cat "$STATE/live-sha" 2>/dev/null || true)"
if [ "$LIVE" = "$SHA" ] && curl -fsS -m 5 "$HEALTH_URL" >/dev/null 2>&1; then log "$SHA already live"; exit 0; fi

# ── migration guard: the suite DB scripts changed between live and target ─────────────────────────────────────────
if [ -n "$LIVE" ] && [ "$FLAG" != --allow-migration ]; then
  if [ -n "$(git diff --name-only "$LIVE" "$SHA" -- scripts/suite 2>/dev/null)" ]; then
    log "scripts/suite changed between $LIVE and $SHA: a database step may be needed first (owner's OK, then --allow-migration)"
    exit 3
  fi
fi

# ── backup ─────────────────────────────────────────────────────────────────────────────────────────────────────────
if "${COMPOSE[@]}" ps --status running --services 2>/dev/null | grep -qx los-mongo; then
  bash "$APP_DIR/deploy/backup.sh" >>"$LOG" 2>&1 || die "backup failed: nothing changed"
fi

switch_to() {  # <sha>: checkout, image (build if not kept), recreate los-app, wait for health
  local s="$1"
  git -c advice.detachedHead=false checkout -q --force --detach "$s"
  if ! docker image inspect "correm-los-app:sha-$s" >/dev/null 2>&1; then
    LOS_TAG="sha-$s" "${COMPOSE[@]}" build los-app >>"$LOG" 2>&1 || return 1
  fi
  LOS_TAG="sha-$s" "${COMPOSE[@]}" up -d --no-deps los-app >>"$LOG" 2>&1 || return 1
  local i
  for i in $(seq 1 36); do
    curl -fsS -m 5 "$HEALTH_URL" >/dev/null 2>&1 && return 0
    sleep 5
  done
  return 1
}

trap - ERR
log "$MODE $SHA (live: ${LIVE:-none})"
if switch_to "$SHA"; then
  [ -n "$LIVE" ] && [ "$LIVE" != "$SHA" ] && echo "$LIVE" > "$STATE/prev-sha"
  echo "$SHA" > "$STATE/live-sha"
  # Keep the newest $KEEP sha images plus live and previous; the rest go.
  keep_re="sha-($SHA|${LIVE:-none})"
  docker image ls --format '{{.Tag}} {{.CreatedAt}}' correm-los-app | grep '^sha-' | sort -k2 -r | awk '{print $1}' \
    | { grep -Ev "^($keep_re)$" || true; } | tail -n +"$KEEP" | while read -r t; do docker image rm "correm-los-app:$t" >/dev/null 2>&1 || true; done
  # (grep -v finding nothing - e.g. the first deploy, one image - must not end the run: set -e + pipefail made it exit 1
  #  AFTER live-sha was written, 18 Dec 2026.)
  log "live: $SHA"
  exit 0
fi
log "$SHA failed health; going back to ${LIVE:-nothing}"
if [ -n "$LIVE" ] && switch_to "$LIVE"; then log "rolled back to $LIVE"; exit 1; fi
log "ROLLBACK FAILED: look now ($APP_DIR, ${COMPOSE[*]} ps)"
exit 5
