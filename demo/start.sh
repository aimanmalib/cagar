#!/usr/bin/env bash
# Runs inside the demo image started by demo/run.sh (ADR 0019): a local fork of Aevum testnet with the real tUSD8,
# Cagar deployed from config/cagar.json by an address nobody holds a key for, the demo guest and demo owner funded
# on the fork only, then the app with its indexer, keeper and the scripted agent model. No real key is used.
set -euo pipefail
cd /app
cfg() { node -e 'const c=require(process.argv[1]); console.log(process.argv[2].split(".").reduce((o,k)=>o[k],c))' /app/config/cagar.json "$1"; }

STATE=/app/state/demo
mkdir -p "$STATE"
CHAIN_PORT=$(cfg demoRun.chainPort)
RPC="http://127.0.0.1:$CHAIN_PORT"
CHAIN_ID=$(cfg networks.fork.chainId)

echo "[demo] forking Aevum testnet ($(cfg networks.aevum.rpc)) as chain $CHAIN_ID"
anvil --fork-url "$(cfg networks.aevum.rpc)" --hardfork shanghai --chain-id "$CHAIN_ID" --host 0.0.0.0 \
  --port "$CHAIN_PORT" --block-time 1 --silent &
for _ in $(seq 1 60); do cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 1; done
cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 || { echo "[demo] the fork did not start: is the Aevum RPC reachable?" >&2; exit 1; }

echo "[demo] deploying Cagar"
make --no-print-directory deploy-fork FORK_RPC="$RPC" DEPLOYMENTS="$STATE" >"$STATE/deploy.log" 2>&1 \
  || { tail -n 30 "$STATE/deploy.log" >&2; exit 1; }
for who in demoGuest demoOwner; do
  make --no-print-directory deal FORK_RPC="$RPC" TO="$(cfg "accounts.$who.local")"
done

node scripts/lib/demo-config.ts config/cagar.json "$STATE/cagar.json"
cp "config/$(cfg agent.systemPromptFile)" "$STATE/"

echo "[demo] starting the app"
cd web
export CAGAR_NETWORK=fork CAGAR_RPC="$RPC" CAGAR_CONFIG="$STATE/cagar.json" CAGAR_DEPLOYMENT="$STATE/$CHAIN_ID.json" \
  CAGAR_WORKER=on CAGAR_DB="$STATE/cagar.db" CAGAR_AGENT_DB="$STATE/agent.sqlite" CAGAR_AGENT_LLM=scripted
exec node_modules/.bin/next start -H 0.0.0.0 -p 3000
