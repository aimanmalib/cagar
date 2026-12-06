#!/usr/bin/env bash
# Keeps the live demo funded (ADR 0044), run by the host's cron. The demo merchants' payout keys stay on the host,
# never in the container (ADR 0024), so this runs here and not in the keeper. Each run:
# 1. scripts/recycle.ts: when the demo guest holds less than recycle.guestBelow, captured tUSD8 goes back to it.
# 2. scripts/topup-gas.ts: a demo capture key below balanceWatch.captureGasBelow gets tQDAY from the relayer.
# Both send nothing while balances are above their thresholds (PRD D15). Cron's PATH is /usr/bin:/bin and its node
# is too old, so deploy/hos.env names NODE_DIR, the folder of a Node 22 binary. One run at a time (flock).
# A failed run sends one warning through NOTIFY_CMD and one note when a run succeeds again.
set -uo pipefail
cd "$(dirname "$0")" || exit 1
# shellcheck disable=SC1091
. ./hos.env
: "${NODE_DIR:?set NODE_DIR in deploy/hos.env to the folder of a Node 22 binary}"
LIVE=../state/live
STATE=../state/deploy/recycle.state
mkdir -p "$LIVE" ../state/deploy

exec 9>"$LIVE/recycle.lock"
flock -n 9 || { echo "$(date -u +%FT%TZ) skipped: another run holds the lock"; exit 0; }

say() { if [ -n "${NOTIFY_CMD:-}" ]; then "$NOTIFY_CMD" "$1" "$2" || echo "notify failed: $1"; else echo "[$2] $1"; fi; }

export PATH="$NODE_DIR:/usr/bin:/bin"
major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" -lt 22 ]; then echo "$(date -u +%FT%TZ) node in NODE_DIR is version $major, Node 22 is needed"; exit 1; fi

failed=0
# shellcheck disable=SC1090
[ -r "$STATE" ] && . "$STATE"

step() { # name script: run one script against Aevum, keep its JSON result and errors under state/live
  (cd ../scripts && ./node_modules/.bin/tsx --env-file-if-exists=../.env "$2" --network aevum \
    --out "../state/live/$1-last.json") >/dev/null 2>"$LIVE/$1.err"
}

problem=""
step recycle recycle.ts || problem="recycling the demo guest's tUSD8 failed"
step topup-gas topup-gas.ts || problem="${problem:+$problem; }topping up a capture key's gas failed or was skipped"

summary=$(jq -r '"guest \(.guestBefore) -> \(.guestAfter) tUSD8, \(.txs | length) transfer(s)"' "$LIVE/recycle-last.json" 2>/dev/null)
gas=$(jq -r '"relayer \(.relayerBefore) -> \(.relayerAfter) tQDAY, \(.txs | length) top-up(s)"' "$LIVE/topup-gas-last.json" 2>/dev/null)
echo "$(date -u +%FT%TZ) ${summary:-recycle: no result}; ${gas:-gas: no result}${problem:+; FAILED: $problem}"

if [ -n "$problem" ]; then
  [ "$failed" = 0 ] && say "Cagar demo funding on ${CAGAR_DOMAIN:-the live site}: $problem. Judges may not be able to place a hold. Errors: state/live/recycle.err and topup-gas.err; the relayer may need a faucet refill." warn
  failed=1
else
  [ "$failed" = 1 ] && say "Cagar demo funding runs normally again." info
  failed=0
fi
printf 'failed=%d\n' "$failed" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
