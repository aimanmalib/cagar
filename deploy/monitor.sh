#!/usr/bin/env bash
# Uptime monitor for the live site (ADR 0024), run by the host's cron every few minutes. Needs only bash, curl and
# coreutils (cron's PATH is /usr/bin:/bin). Two jobs:
# 1. Ask the public /api/status. After MONITOR_FAILS failed checks in a row (no answer, not 200, RPC down, or
#    indexer behind/off) send one warning; send one note when it recovers.
# 2. Forward each new line the keeper wrote to state/live/alerts.log (deploy/alert-file.sh) as a warning.
# 3. When NODE_DIR (folder of a Node 22 binary) is set, run scripts/balances.ts (ADR 0044) and send one warning per
#    balance that drops below its config/cagar.json `balanceWatch` threshold, and one note when all are fine again.
#    BALANCE_CONFIG (optional) points at another config file, to drill the warning with raised thresholds.
# NOTIFY_CMD (deploy/hos.env) is run as `$NOTIFY_CMD "<message>" warn|info`; empty = print only.
set -uo pipefail
cd "$(dirname "$0")" || exit 1
# shellcheck disable=SC1091
. ./hos.env
: "${CAGAR_DOMAIN:?}"
FAILS_MAX=${MONITOR_FAILS:-3}
STATE=../state/deploy/monitor.state
ALERTS=../state/live/alerts.log
mkdir -p ../state/deploy

say() { if [ -n "${NOTIFY_CMD:-}" ]; then "$NOTIFY_CMD" "$1" "$2" || echo "notify failed: $1"; else echo "[$2] $1"; fi; }

fails=0; sent=0; lines=0; lowids=""
# shellcheck disable=SC1090
[ -r "$STATE" ] && . "$STATE"

body=$(curl -s -m 20 -w '\n%{http_code}' "https://$CAGAR_DOMAIN/api/status" 2>/dev/null) || body=$'\n000'
code=${body##*$'\n'}
json=${body%$'\n'*}
problem=""
if [ "$code" != 200 ]; then problem="answered HTTP $code"
elif ! grep -q '"rpc":"up"' <<<"$json"; then problem="reports the Aevum RPC as down"
elif ! grep -q '"indexer":"ok"' <<<"$json"; then problem="reports the indexer as behind or off"
fi

if [ -n "$problem" ]; then
  fails=$((fails + 1))
  if [ "$fails" -ge "$FAILS_MAX" ] && [ "$sent" = 0 ]; then
    say "Cagar live site $CAGAR_DOMAIN $problem for $fails checks in a row. Visitors may see an error banner or no page. Check: deploy/deploy.sh --status; undo the last deploy: deploy/deploy.sh --rollback" warn
    sent=1
  fi
else
  [ "$sent" = 1 ] && say "Cagar live site $CAGAR_DOMAIN is answering normally again." info
  fails=0; sent=0
fi

if [ -r "$ALERTS" ]; then
  total=$(wc -l < "$ALERTS")
  [ "$total" -lt "$lines" ] && lines=0   # the file was replaced: start again from its top
  if [ "$total" -gt "$lines" ]; then
    tail -n +"$((lines + 1))" "$ALERTS" | head -n "$((total - lines))" | while IFS=$'\t' read -r at _level text; do
      say "Cagar keeper ($at): $text" warn
    done
    lines=$total
  fi
fi

if [ -n "${NODE_DIR:-}" ]; then
  low=$(cd ../scripts && PATH="$NODE_DIR:/usr/bin:/bin" ./node_modules/.bin/tsx balances.ts --network aevum ${BALANCE_CONFIG:+--config "$BALANCE_CONFIG"} 2>../state/deploy/balances.err) \
    || low=$'low\tbalance-check\tthe balance check could not read the chain (state/deploy/balances.err)'
  now=""
  while IFS=$'\t' read -r kind id text; do
    [ "$kind" = low ] || continue
    now="$now,$id"
    case ",$lowids," in *",$id,"*) ;; *) say "Cagar demo balance low: $text. deploy/recycle-cron.sh refills the guest and capture keys from what merchants captured and from the relayer; if the relayer itself is low, it needs a faucet refill." warn ;; esac
  done <<<"$low"
  now=${now#,}
  [ -n "$lowids" ] && [ -z "$now" ] && say "Cagar demo balances are all above their thresholds again." info
  lowids=$now
fi

printf 'fails=%d\nsent=%d\nlines=%d\nlowids=%q\n' "$fails" "$sent" "$lines" "$lowids" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
