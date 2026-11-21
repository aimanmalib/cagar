#!/usr/bin/env bash
# Browser suite end to end (ADR 0014): start a throwaway chain, deploy Cagar with config/cagar.json, fund the demo
# guest, build and start the app with its indexer and keeper, run the Playwright suite (Chromium 1440, WebKit
# iPhone 13, Chromium 320), then stop everything it started and delete its files.
#
#   bash scripts/e2e.sh [--network anvil|fork] [--skip-build] [-- <playwright test args>]
#
# anvil (default) = empty local chain with MockUSD8; fork = local copy of Aevum testnet with the real tUSD8
# (needs the public RPC). --skip-build reuses web/.next when it was built for the same network.
# Screenshots go to SHOTS_DIR (default state/shots). Needs forge, anvil, cast, pnpm and the Playwright browsers.
set -euo pipefail
cd "$(dirname "$0")/.."

NETWORK=anvil
BUILD=1
while [ $# -gt 0 ]; do
  case "$1" in
    --network) NETWORK=$2; shift 2 ;;
    --skip-build) BUILD=0; shift ;;
    --) shift; break ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
case "$NETWORK" in anvil|fork) ;; *) echo "--network must be anvil or fork" >&2; exit 2 ;; esac
AEVUM_RPC=${AEVUM_RPC:-https://rpc-test.qday.info}

mkdir -p state
WORK=$(mktemp -d "$PWD/state/e2e.XXXXXX")  # under state/: forge may only write there (contracts/foundry.toml)
ANVIL_PID=
APP_PID=
cleanup() {
  [ -z "$APP_PID" ] || kill -- "-$APP_PID" 2>/dev/null || true
  [ -z "$ANVIL_PID" ] || kill "$ANVIL_PID" 2>/dev/null || true
  wait 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT
# On failure: the app's own messages (not the indexer's progress lines) and the page snapshot of the first failures.
fail() {
  printf 'e2e FAILED: %s\n' "$1" >&2
  [ ! -f "$WORK/app.log" ] || grep -v '^\[indexer\] indexed' "$WORK/app.log" | tail -n 40 >&2
  find test-results -name error-context.md 2>/dev/null | head -n 2 | while read -r f; do
    printf '\n--- %s\n' "$f" >&2; grep -v '^\s*$' "$f" | sed -n '/^# Error details/,$p' | head -n 80 >&2
  done
  # What the receipt page reads for the last hold the relayer placed.
  local hold
  hold=$(grep -o 'authorize hold:0x[0-9a-f]*' "$WORK/app.log" 2>/dev/null | tail -n 1 | cut -d: -f2) || true
  if [ -n "$hold" ] && [ -n "${BASE:-}" ]; then
    printf '\n--- GET /api/holds/%s/state and /api/holds/%s\n' "$hold" "$hold" >&2
    curl -sS -m 10 "$BASE/api/holds/$hold/state" >&2 || true; echo >&2
    curl -sS -m 10 "$BASE/api/holds/$hold" | head -c 600 >&2 || true; echo >&2
  fi
  exit 1
}
free_port() { python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
cfg() { node -e 'const c=require(process.argv[1]); console.log(process.argv[2].split(".").reduce((o,k)=>o[k],c))' "$PWD/config/cagar.json" "$1"; }

# 1. Chain. One block a second: the indexer only stores events once they have confirmations on top.
CHAIN_PORT=$(free_port)
RPC="http://127.0.0.1:$CHAIN_PORT"
if [ "$NETWORK" = fork ]; then
  anvil --fork-url "$AEVUM_RPC" --hardfork shanghai --chain-id "$(cfg networks.fork.chainId)" --port "$CHAIN_PORT" \
    --block-time 1 --silent &
else
  anvil --hardfork shanghai --port "$CHAIN_PORT" --block-time 1 --silent &
fi
ANVIL_PID=$!
for _ in $(seq 1 60); do cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 1; done
cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 || fail "chain did not start on $RPC"

# 2. Contracts and money for the demo guest and the demo owner (local accounts from the config).
GUEST=$(cfg accounts.demoGuest.local)
OWNER=$(cfg accounts.demoOwner.local)
if [ "$NETWORK" = fork ]; then
  make deploy-fork FORK_RPC="$RPC" DEPLOYMENTS="$WORK" >"$WORK/deploy.log" 2>&1 || { tail -n 30 "$WORK/deploy.log"; fail deploy; }
  DEPLOYMENT="$WORK/$(cfg networks.fork.chainId).json"
  make deal FORK_RPC="$RPC" TO="$GUEST" >/dev/null || fail "deal to the demo guest"
  make deal FORK_RPC="$RPC" TO="$OWNER" >/dev/null || fail "deal to the demo owner"
else
  make deploy-local LOCAL_RPC="$RPC" DEPLOYMENTS="$WORK" >"$WORK/deploy.log" 2>&1 || { tail -n 30 "$WORK/deploy.log"; fail deploy; }
  DEPLOYMENT="$WORK/$(cfg networks.anvil.chainId).json"
  make mint LOCAL_RPC="$RPC" TO="$GUEST" CHECKOUT="$(node -p "require('$DEPLOYMENT').holdVault")" >/dev/null || fail "mint to the demo guest"
  make mint LOCAL_RPC="$RPC" TO="$OWNER" CHECKOUT="$(node -p "require('$DEPLOYMENT').holdVault")" >/dev/null || fail "mint to the demo owner"
fi

# 3. Test copy of the config: the suite places more demo holds, host actions, mandates and agent runs from one IP
#    than a visitor may. The limits themselves are covered by the relayer, host-desk and agent unit tests.
#    The agent's system prompt is read beside the config, so it is copied too.
CONFIG="$WORK/cagar.json"
node -e '
  const fs = require("fs"); const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  c.relayer.demoGuestPerIpPerDay = 1000; c.relayer.perIpPerMinute = 1000; c.relayer.perPayerPerMinute = 1000;
  c.host.perIpPerMinute = 1000;
  c.agent.runsPerDay = 1000; c.agent.runsPerIpPerDay = 1000; c.agent.mandatesPerIpPerDay = 1000;
  fs.writeFileSync(process.argv[2], JSON.stringify(c, null, 2));' "$PWD/config/cagar.json" "$CONFIG"
cp "config/$(cfg agent.systemPromptFile)" "$WORK/"

# 4. App, with the scripted agent model (local chains only, ADR 0016). `next build` sometimes stops on a transient error and passes when run again: up to three tries.
if [ "$BUILD" = 1 ]; then
  for try in 1 2 3; do
    NEXT_PUBLIC_NETWORKS=$NETWORK pnpm build >"$WORK/build.log" 2>&1 && break
    echo "next build failed (try $try of 3)"; tail -n 5 "$WORK/build.log"
    [ "$try" -lt 3 ] || fail "next build"
  done
fi
APP_PORT=$(free_port)
BASE="http://127.0.0.1:$APP_PORT"
(
  cd web
  CAGAR_NETWORK=$NETWORK CAGAR_RPC=$RPC CAGAR_CONFIG=$CONFIG CAGAR_DEPLOYMENT=$DEPLOYMENT CAGAR_WORKER=on \
    CAGAR_DB="$WORK/cagar.db" CAGAR_AGENT_DB="$WORK/agent.sqlite" CAGAR_AGENT_LLM=scripted exec setsid node_modules/.bin/next start -H 127.0.0.1 -p "$APP_PORT"
) >"$WORK/app.log" 2>&1 &
APP_PID=$!
for _ in $(seq 1 90); do
  curl -fsS "$BASE/api/status" 2>/dev/null | grep '"indexer":"ok"' >/dev/null && break
  kill -0 "$APP_PID" 2>/dev/null || fail "the app stopped"
  sleep 1
done
curl -fsS "$BASE/api/status" | grep '"indexer":"ok"' >/dev/null || fail "the app or its indexer is not ready"

# 5. Suite. A run that reports 0 tests, skips any or needed a retry fails, like the other gate steps.
REPORT="$WORK/e2e.json"
E2E_BASE_URL=$BASE E2E_RPC=$RPC E2E_DEPLOYMENT=$DEPLOYMENT E2E_CONFIG=$CONFIG E2E_JSON=$REPORT \
  pnpm exec playwright test "$@" || fail "playwright"
node -e '
  const s = require(process.argv[1]).stats;
  console.log(`e2e: ${s.expected} passed, ${s.unexpected} failed, ${s.flaky} flaky, ${s.skipped} skipped`);
  process.exit(s.expected > 0 && s.unexpected === 0 && s.flaky === 0 && s.skipped === 0 ? 0 : 1);' "$REPORT" \
  || fail "the suite must run every test and pass each one first time"
