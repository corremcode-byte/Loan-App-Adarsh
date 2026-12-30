#!/usr/bin/env bash
# =====================================================================================================================
# deploy/setup-env.sh for LOS: adds (or removes) the Correm Suite settings in the EXISTING deploy/prod/los.env.
# Non-interactive. Run on liveserver04 from the LOS checkout, after the platform's connect-suite has written
# /var/www/correm-platform/deploy/prod/connect/los.env:
#
#     sudo CORREM_SUITE=1 bash deploy/setup-env.sh          suite mode on
#     sudo CORREM_SUITE=0 bash deploy/setup-env.sh          standalone again (SUITE_* removed)
#
# What it does (nothing else; it never starts or stops containers and never touches the database):
#   1. Backs up los.env to los.env.bak-<date> (mode 600).
#   2. CORREM_SUITE=1: sets SUITE_URL, SUITE_APP_ID, SUITE_APP_SECRET from the platform's connect/los.env (never
#      generated here), fills in the ${DOMAIN} placeholder connect-suite leaves in SUITE_URL (17 Dec Finvaya lesson),
#      and sets PUBLIC_URL=https://$LOS_DOMAIN and SECURE_COOKIES=1.
#   3. Keeps every other line byte for byte (MONGODB_URI, OTP, SMTP, CRM_* are never changed). Prints key names only.
# LOS_DOMAIN: default los.corremadvisory.com. SUITE_DOMAIN: default corremadvisory.com.
# Then restart the app: docker compose -p correm-los -f deploy/docker-compose.suite.yml up -d --no-deps los-app
# =====================================================================================================================
set -Eeuo pipefail
umask 077
trap 'echo "setup-env: failed at line $LINENO" >&2; exit 1' ERR

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${LOS_ENV_FILE:-$SCRIPT_DIR/prod/los.env}"
SUITE_ENABLED="${CORREM_SUITE:-0}"
PLATFORM_DIR="${CORREM_PLATFORM_DIR:-/var/www/correm-platform}"
CONNECT_FILE="${LOS_CONNECT_FILE:-$PLATFORM_DIR/deploy/prod/connect/los.env}"
DOMAIN_NAME="${LOS_DOMAIN:-los.corremadvisory.com}"
SUITE_DOMAIN_NAME="${SUITE_DOMAIN:-corremadvisory.com}"

die() { echo "setup-env: $*" >&2; exit 1; }

[ -f "$ENV_FILE" ] || die "$ENV_FILE not found (this script only edits the existing file)"
case "$DOMAIN_NAME" in *[!A-Za-z0-9.-]*|"") die "LOS_DOMAIN is not a host name" ;; esac
case "$SUITE_DOMAIN_NAME" in *[!A-Za-z0-9.-]*|"") die "SUITE_DOMAIN is not a host name" ;; esac

read_key() {
  sed -n "s/^[[:space:]]*$2[[:space:]]*=[[:space:]]*//p" "$1" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"
}

KEYS=(SUITE_URL SUITE_APP_ID SUITE_APP_SECRET PUBLIC_URL SECURE_COOKIES)
declare -A SET=()
if [ "$SUITE_ENABLED" = "1" ]; then
  [ -r "$CONNECT_FILE" ] || die "$CONNECT_FILE not readable: run the platform's connect-suite for los first"
  for k in SUITE_URL SUITE_APP_ID SUITE_APP_SECRET; do
    v="$(read_key "$CONNECT_FILE" "$k")"
    [ -n "$v" ] || die "$k is empty in $CONNECT_FILE"
    SET[$k]="$v"
  done
  [ "${SET[SUITE_APP_ID]}" = "los" ] || die "SUITE_APP_ID in $CONNECT_FILE is not los"
  [ "${#SET[SUITE_APP_SECRET]}" -ge 32 ] || die "SUITE_APP_SECRET in $CONNECT_FILE is too short"
  u="${SET[SUITE_URL]}"
  u="${u//\$\{DOMAIN\}/$SUITE_DOMAIN_NAME}"
  u="${u//\{DOMAIN\}/$SUITE_DOMAIN_NAME}"
  u="${u%/}"
  [[ "$u" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?$ ]] || die "SUITE_URL is not a plain https URL after filling in SUITE_DOMAIN"
  SET[SUITE_URL]="$u"
  SET[PUBLIC_URL]="https://$DOMAIN_NAME"
  SET[SECURE_COOKIES]="1"
elif [ "$SUITE_ENABLED" != "0" ]; then
  die "CORREM_SUITE must be 0 or 1"
fi

backup="$ENV_FILE.bak-$(date +%Y%m%d-%H%M%S)"
cp -p "$ENV_FILE" "$backup"
chmod 600 "$backup"

tmp="$(mktemp "$ENV_FILE.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
grep -Ev "^[[:space:]]*($(IFS='|'; echo "${KEYS[*]}"))[[:space:]]*=" "$ENV_FILE" | grep -v '^# LOS suite settings (deploy/setup-env.sh' > "$tmp" || true
if [ "$SUITE_ENABLED" = "1" ]; then
  [ -z "$(tail -c 1 "$tmp")" ] || echo >> "$tmp"
  echo "# LOS suite settings (deploy/setup-env.sh, $(date +%Y-%m-%d))" >> "$tmp"
  for k in "${KEYS[@]}"; do printf '%s=%s\n' "$k" "${SET[$k]}" >> "$tmp"; done
fi
chmod --reference="$ENV_FILE" "$tmp" 2>/dev/null || chmod 600 "$tmp"
chown --reference="$ENV_FILE" "$tmp" 2>/dev/null || true
mv "$tmp" "$ENV_FILE"
trap - EXIT

if [ "$SUITE_ENABLED" = "1" ]; then echo "setup-env: suite mode set in $ENV_FILE (keys: ${KEYS[*]}); backup: $backup"
else echo "setup-env: standalone: ${KEYS[*]} removed from $ENV_FILE; backup: $backup"; fi
echo "setup-env: restart los-app to load it."
