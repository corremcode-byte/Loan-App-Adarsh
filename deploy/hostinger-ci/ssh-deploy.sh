#!/usr/bin/env bash
# Used by .github/workflows/deploy.yml and rollback.yml only: sends the git bundle of main to the Hostinger VPS, where
# this repo's key has a forced command (correm-hostinger-ci-gate <app>) that accepts only
# deploy|rollback <sha> [--allow-migration] | status. The app is fixed by the key on the server, not chosen here.
#   bash deploy/hostinger-ci/ssh-deploy.sh deploy|rollback <40-hex sha> [--allow-migration]   (needs $RUNNER_TEMP/main.bundle)
#   bash deploy/hostinger-ci/ssh-deploy.sh status
# Env (GitHub secrets): HOSTINGER_DEPLOY_SSH_KEY (private key), HOSTINGER_KNOWN_HOSTS (server's public host key).
# Neither is ever printed; the key file lives in a 0700 temp folder removed on exit.
# "Another deploy is running" (75: CRM, LMS and LOS share one server lock) is retried every 60 s for up to 30 min.
set -euo pipefail
HOST=147.93.106.72
PORT=22
REMOTE_USER=hostinger-deploy
MODE=${1:-}; SHA=${2:-}; FLAG=${3:-}

case "$MODE" in
  status) CMD=status; IN=/dev/null ;;
  deploy|rollback)
    [[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "::error::bad sha"; exit 2; }
    [ -z "$FLAG" ] || [ "$FLAG" = --allow-migration ] || { echo "::error::bad option"; exit 2; }
    CMD="$MODE $SHA${FLAG:+ $FLAG}"; IN="$RUNNER_TEMP/main.bundle"
    [ -s "$IN" ] || { echo "::error::no bundle at $IN"; exit 2; } ;;
  *) echo "::error::usage: deploy|rollback <sha> [--allow-migration] | status"; exit 2 ;;
esac
if [ -z "${HOSTINGER_DEPLOY_SSH_KEY:-}" ] || [ -z "${HOSTINGER_KNOWN_HOSTS:-}" ]; then
  echo "::error::Repo secrets HOSTINGER_DEPLOY_SSH_KEY and HOSTINGER_KNOWN_HOSTS must be set (Settings -> Secrets and variables -> Actions)."
  exit 1
fi

umask 077
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
printf '%s\n' "$HOSTINGER_DEPLOY_SSH_KEY" | tr -d '\r' > "$D/key"
printf '%s\n' "$HOSTINGER_KNOWN_HOSTS" | tr -d '\r' > "$D/known_hosts"

for try in $(seq 1 30); do
  echo "-> $REMOTE_USER@$HOST:$PORT  $CMD   (try $try)"
  set +e
  ssh -T -i "$D/key" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile="$D/known_hosts" -o ConnectTimeout=20 -o ServerAliveInterval=30 -o ServerAliveCountMax=40 \
    -p "$PORT" "$REMOTE_USER@$HOST" "$CMD" < "$IN"
  RC=$?
  set -e
  [ "$RC" = 75 ] || break
  echo "::warning::Another Hostinger deploy is running; waiting 60 s."; sleep 60
done

case $RC in
  0)   echo "::notice::$MODE OK${SHA:+ ($SHA)}" ;;
  1)   echo "::error::Deploy failed; the server rolled back to the previous version (see the log above)." ;;
  2)   echo "::error::The server refused the request (bad command/arguments)." ;;
  3)   echo "::error::Migration files changed: STOPPED, nothing changed. After the owner's OK run this workflow by hand (Run workflow) with allow_migration ticked." ;;
  4)   echo "::error::Refused before any change (bundle/sha not on main / not the tip, server not ready, or files changed by hand on the server)." ;;
  5)   echo "::error::DEPLOY FAILED AND ROLLBACK FAILED: the app may be down. Check the server now." ;;
  75)  echo "::error::Another Hostinger deploy kept the lock for 30 min. Re-run this job later." ;;
  255) echo "::error::SSH failed (network, firewall, host key or key not accepted)." ;;
  *)   echo "::error::Unexpected exit $RC." ;;
esac
exit "$RC"
