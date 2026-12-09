#!/usr/bin/env bash
# Daily judge-path smoke test (V3, ADR 0057), run by the host's cron once a day during judging. scripts/judge-smoke.ts
# walks what a judge does on the live site: a demo-guest hold, the host's two itemized captures and a release, both
# receipts checked, then the agent with the guard off refused by the contract. It needs the demo guest's and a demo
# merchant's capture key, which stay on the host, never in the container (ADR 0024), so it runs here.
# After smoke.until in config/cagar.json the script sends nothing and this exits 0 (PRD D15). Cron's PATH is
# /usr/bin:/bin and its node is too old, so deploy/hos.env names NODE_DIR, the folder of a Node 22 binary.
# One run at a time (flock). A failed run sends a warning through CAGAR_NOTIFY_CMD (or NOTIFY_CMD from hos.env);
# the first passing run after a failure sends a note. SMOKE_APP overrides the site URL (https://$CAGAR_DOMAIN).
set -uo pipefail
cd "$(dirname "$0")" || exit 1
# shellcheck disable=SC1091
. ./hos.env
: "${NODE_DIR:?set NODE_DIR in deploy/hos.env to the folder of a Node 22 binary}"
LIVE=../state/live
STATE=../state/deploy/smoke.state
mkdir -p "$LIVE" ../state/deploy
NOTIFY="${CAGAR_NOTIFY_CMD:-${NOTIFY_CMD:-}}"
APP="${SMOKE_APP:-https://${CAGAR_DOMAIN:?set CAGAR_DOMAIN in deploy/hos.env}}"

exec 9>"$LIVE/smoke.lock"
flock -n 9 || { echo "$(date -u +%FT%TZ) skipped: another run holds the lock"; exit 0; }

say() { if [ -n "$NOTIFY" ]; then "$NOTIFY" "$1" "$2" || echo "notify failed: $1"; else echo "[$2] $1"; fi; }

# Past smoke.until: nothing to do, and no node started at all.
until_at=$(jq -r '.smoke.until // empty' ../config/cagar.json 2>/dev/null)
until_s=$(date -d "$until_at" +%s 2>/dev/null || echo 0)
if [ "$until_s" -gt 0 ] && [ "$(date +%s)" -gt "$until_s" ]; then echo "$(date -u +%FT%TZ) skipped: past smoke.until $until_at"; exit 0; fi

export PATH="$NODE_DIR:/usr/bin:/bin"
major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" -lt 22 ]; then echo "$(date -u +%FT%TZ) node in NODE_DIR is version $major, Node 22 is needed"; exit 1; fi

failed=0
# shellcheck disable=SC1090
[ -r "$STATE" ] && . "$STATE"

rm -f "$LIVE/smoke-last.json"
(cd ../scripts && ./node_modules/.bin/tsx --env-file-if-exists=../.env judge-smoke.ts --network aevum --app "$APP" \
  --out "../state/live/smoke-last.json") > "$LIVE/smoke.out" 2>"$LIVE/smoke.err"
rc=$?
line=$(tail -n 1 "$LIVE/smoke.out" 2>/dev/null)
echo "$(date -u +%FT%TZ) rc=$rc ${line:-no output}"
if grep -q '"skipped"' "$LIVE/smoke-last.json" 2>/dev/null; then exit 0; fi

if [ "$rc" -ne 0 ]; then
  why=$(jq -r '.error // empty' "$LIVE/smoke-last.json" 2>/dev/null)
  say "Cagar judge-path smoke test on $APP failed: ${why:-see state/live/smoke.err}. A judge walking the demo may hit the same step. Check the site and the demo balances." warn
  failed=1
else
  [ "$failed" = 1 ] && say "Cagar judge-path smoke test passes again on $APP." info
  failed=0
fi
printf 'failed=%d\n' "$failed" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
exit "$rc"
