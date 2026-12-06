#!/usr/bin/env bash
# Full test gate, run in CI and locally: contracts (build, Shanghai opcode check, unit tests, fork tests),
# TypeScript types, unit tests when present, the browser suite, and a secret scan of the whole git history.
#
# Every test step must prove that tests actually ran: a step that reports 0 tests, or skips more tests
# than it is allowed to, fails the gate. The only allowed skip is the fork suite when the public Aevum RPC
# is unreachable (see docs/decisions/0001-start-from-aevum-starter-kit.md).
set -euo pipefail
cd "$(dirname "$0")/.."

# Git hooks export GIT_* pointing at the real repository; tests that run git in temp folders must not inherit them.
while IFS= read -r name; do unset "$name"; done < <(env | sed -n 's/^\(GIT_[A-Z_]*\)=.*/\1/p')
export NO_COLOR=1 FOUNDRY_DISABLE_NIGHTLY_WARNING=1

# Pinned tool versions (checksums from the official release pages).
FOUNDRY_VERSION=v1.8.7
FOUNDRY_SHA256=ba470eb718e779e4b0e3f1520b5284231b1bf98e9a39de07fb8f77ed70525bcf
GITLEAKS_VERSION=8.30.1
GITLEAKS_SHA256=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb
# The compiler pinned in contracts/foundry.toml, fetched here with retries and a checksum so forge never has to
# download its compiler list (a runner once failed on that request alone, ADR 0029).
SOLC_VERSION=0.8.24
SOLC_BUILD=solc-linux-amd64-v0.8.24+commit.e11b9ed9
SOLC_SHA256=fb03a29a517452b9f12bcf459ef37d0a543765bb3bbc911e70a87d6a37c30d5f
AEVUM_RPC=${AEVUM_RPC:-https://rpc-test.qday.info}
AEVUM_CHAIN_ID=44005
# Fork-suite runs allowed when every failure is an RPC transport error, and the pause between them (ADR 0036).
FORK_ATTEMPTS=3
FORK_RETRY_WAIT=15
# Line and statement coverage every core contract must keep (ADR 0005).
COVERAGE_MIN=95
COVERAGE_CORE=(src/HoldVault.sol src/MandateBook.sol src/MerchantRegistry.sol)

TOOLS_DIR=${CAGAR_TOOLS_DIR:-$HOME/.cache/cagar-gate-tools}
LOG_DIR=$(mktemp -d)
ANVIL_PID=
DEPLOY_DIR=
cleanup() {
  [ -z "$ANVIL_PID" ] || kill "$ANVIL_PID" 2>/dev/null || true
  [ -z "$DEPLOY_DIR" ] || rm -rf "$DEPLOY_DIR"
  rm -rf "$LOG_DIR"
}
trap cleanup EXIT

step() { printf '\n== %s\n' "$1"; }
fail() { printf 'gate FAILED: %s\n' "$1" >&2; exit 1; }

# fetch <url> <sha256> <dest dir>: download a release tarball, verify it, unpack it.
fetch() {
  local url=$1 sum=$2 dest=$3 tgz
  tgz="$LOG_DIR/$(basename "$url")"
  curl -fsSL --retry 3 -o "$tgz" "$url"
  echo "$sum  $tgz" | sha256sum -c --quiet - || fail "checksum mismatch for $url"
  mkdir -p "$dest" && tar -xzf "$tgz" -C "$dest"
}

ensure_tools() {
  if ! command -v forge >/dev/null; then
    [ -x "$TOOLS_DIR/foundry-$FOUNDRY_VERSION/forge" ] || fetch \
      "https://github.com/foundry-rs/foundry/releases/download/$FOUNDRY_VERSION/foundry_${FOUNDRY_VERSION}_linux_amd64.tar.gz" \
      "$FOUNDRY_SHA256" "$TOOLS_DIR/foundry-$FOUNDRY_VERSION"
    export PATH="$TOOLS_DIR/foundry-$FOUNDRY_VERSION:$PATH"
  fi
  if ! command -v gitleaks >/dev/null; then
    [ -x "$TOOLS_DIR/gitleaks-$GITLEAKS_VERSION/gitleaks" ] || fetch \
      "https://github.com/gitleaks/gitleaks/releases/download/v$GITLEAKS_VERSION/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" \
      "$GITLEAKS_SHA256" "$TOOLS_DIR/gitleaks-$GITLEAKS_VERSION"
    export PATH="$TOOLS_DIR/gitleaks-$GITLEAKS_VERSION:$PATH"
  fi
  local solc="$TOOLS_DIR/solc-$SOLC_VERSION/solc"
  if ! { [ -x "$solc" ] && echo "$SOLC_SHA256  $solc" | sha256sum -c --quiet - 2>/dev/null; }; then
    mkdir -p "$(dirname "$solc")"
    curl -fsSL --retry 5 --retry-all-errors -o "$solc.part" "https://binaries.soliditylang.org/linux-amd64/$SOLC_BUILD"
    echo "$SOLC_SHA256  $solc.part" | sha256sum -c --quiet - || fail "checksum mismatch for $SOLC_BUILD"
    chmod +x "$solc.part" && mv "$solc.part" "$solc"
  fi
  "$solc" --version | grep -q "Version: $SOLC_VERSION+" || fail "solc at $solc is not $SOLC_VERSION"
  grep -q "^solc_version = \"$SOLC_VERSION\"$" contracts/foundry.toml || fail "contracts/foundry.toml no longer pins solc $SOLC_VERSION"
  export FOUNDRY_SOLC="$solc"
  forge --version | head -n 1
  echo "gitleaks $(gitleaks version)"
}

# forge_counted <label> <max skipped> <forge test args…>: run forge test, then require ≥ 1 passed test,
# 0 failed and at most <max skipped> skipped, read from forge's final summary line.
forge_counted() {
  local label=$1 max_skip=$2
  shift 2
  (cd contracts && forge test "$@") 2>&1 | tee "$LOG_DIR/$label.log"
  forge_summary "$label" "$max_skip" "$LOG_DIR/$label.log"
}

# fork_counted <forge test args…>: the fork suite reads chain state from the public Aevum RPC, which sometimes
# resets a connection mid-run. A run where every failing test failed on such a transport error is retried, up to
# FORK_ATTEMPTS runs; any failure on a test's own assertion fails the gate at once (ADR 0036).
fork_counted() {
  local log="$LOG_DIR/fork.log" attempt=1
  until (cd contracts && forge test "$@") 2>&1 | tee "$log"; do
    scripts/fork-rpc-flake.sh "$log" || fail "fork: a test failed on its own assertion, not on the RPC"
    [ "$attempt" -lt "$FORK_ATTEMPTS" ] || fail "fork: the Aevum RPC dropped requests on all $FORK_ATTEMPTS runs"
    echo "fork: run $attempt failed only on RPC transport errors; retrying in ${FORK_RETRY_WAIT}s"
    attempt=$((attempt + 1))
    sleep "$FORK_RETRY_WAIT"
  done
  forge_summary fork 0 "$log"
}

# forge_summary <label> <max skipped> <log>: check forge's final summary line in <log>.
forge_summary() {
  local label=$1 max_skip=$2 log=$3 summary passed failed skipped
  summary=$(grep -E '^Ran [0-9]+ test suites?' "$log" | tail -n 1 || true)
  [ -n "$summary" ] || fail "$label: no forge summary line (did any test run?)"
  passed=$(sed -nE 's/.*: ([0-9]+) tests passed.*/\1/p' <<<"$summary")
  failed=$(sed -nE 's/.* ([0-9]+) failed.*/\1/p' <<<"$summary")
  skipped=$(sed -nE 's/.* ([0-9]+) skipped.*/\1/p' <<<"$summary")
  [ "${passed:-0}" -ge 1 ] || fail "$label: 0 tests passed"
  [ "${failed:-1}" -eq 0 ] || fail "$label: $failed failed"
  [ "${skipped:-0}" -le "$max_skip" ] || fail "$label: $skipped skipped (allowed $max_skip)"
  echo "$label: $passed passed, $failed failed, $skipped skipped"
}

# Every core contract keeps COVERAGE_MIN % lines and statements. Fuzz runs are lowered (quick profile):
# coverage measures which code the tests reach, the 10,000-run fuzzing already ran in the unit step.
coverage_check() {
  local log="$LOG_DIR/coverage.log" file row lines stmts
  (cd contracts && FOUNDRY_PROFILE=quick forge coverage --no-match-path 'test/fork/*' \
    --no-match-coverage '(test|script|mocks)/' --report summary) 2>&1 | tee "$log"
  for file in "${COVERAGE_CORE[@]}"; do
    row=$(grep -F "| $file " "$log" || true)
    [ -n "$row" ] || fail "coverage: no row for $file"
    lines=$(awk -F'|' '{gsub(/%.*/, "", $3); gsub(/ /, "", $3); print $3}' <<<"$row")
    stmts=$(awk -F'|' '{gsub(/%.*/, "", $4); gsub(/ /, "", $4); print $4}' <<<"$row")
    awk -v l="$lines" -v s="$stmts" -v m="$COVERAGE_MIN" 'BEGIN { exit !(l >= m && s >= m) }' \
      || fail "coverage: $file lines $lines %, statements $stmts % (need $COVERAGE_MIN %)"
    echo "coverage: $file lines $lines %, statements $stmts %"
  done
}

# Cycle (a), the relayer smoke, the worker smoke, the agent smoke, the MCP smoke and the API cycles end to end on a throwaway anvil chain (MockUSD8): deploy with config/cagar.json, then authorize,
# capture twice and release through the TypeScript script, which checks every balance on chain (ADR 0006).
cycle_local() {
  local port rpc
  # forge may only write under state/ (contracts/foundry.toml fs_permissions).
  mkdir -p state && DEPLOY_DIR=$(mktemp -d "$PWD/state/gate-deploy.XXXXXX")
  port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
  rpc="http://127.0.0.1:$port"
  anvil --hardfork shanghai --port "$port" --silent &
  ANVIL_PID=$!
  for _ in $(seq 1 30); do cast chain-id --rpc-url "$rpc" >/dev/null 2>&1 && break; sleep 1; done
  make deploy-local LOCAL_RPC="$rpc" DEPLOYMENTS="$DEPLOY_DIR" >"$LOG_DIR/deploy-local.log" 2>&1 \
    || { tail -n 30 "$LOG_DIR/deploy-local.log"; fail "deploy-local"; }
  pnpm --filter @cagar/scripts cycle-a --network anvil --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/cycle-a.json" || fail "cycle (a) on anvil"
  grep -q '"ok": true' "$LOG_DIR/cycle-a.json" || fail "cycle (a) did not report ok"
  # Relayer on the same chain: demo-guest hold, idempotent replay, named revert, expired release (ADR 0008).
  pnpm --filter @cagar/server relay-smoke --network anvil --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/relay-smoke.json" || fail "relay smoke on anvil"
  grep -q '"ok": true' "$LOG_DIR/relay-smoke.json" || fail "relay smoke did not report ok"
  # Indexer + keeper on the same chain: the hold is indexed after confirmations, the keeper releases it on expiry (ADR 0009).
  pnpm --filter @cagar/server worker-smoke --network anvil --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/worker-smoke.json" || fail "worker smoke on anvil"
  grep -q '"ok": true' "$LOG_DIR/worker-smoke.json" || fail "worker smoke did not report ok"
  # Booking agent with a scripted model on the same chain: mandate with permit, guarded booking, guard and contract
  # refusals by name, no tUSD8 moved outside the mandate (ADR 0015).
  pnpm --filter @cagar/server agent-smoke --network anvil --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/agent-smoke.json" || fail "agent smoke on anvil"
  grep -q '"ok": true' "$LOG_DIR/agent-smoke.json" || fail "agent smoke did not report ok"
  # MCP server binary over stdio with the official client, against the real relayer and 402 API on 127.0.0.1:
  # mandate_info, a booked place_hold, hold_status, and the contract refusing a merchant outside the mandate (ADR 0018).
  pnpm --filter @cagar/server mcp-smoke --network anvil --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/mcp-smoke.json" >/dev/null || fail "MCP smoke on anvil"
  grep -q '"ok": true' "$LOG_DIR/mcp-smoke.json" || fail "MCP smoke did not report ok"
  # Injection drill with the scripted model: every variant of config/drill.json, guard on and off, each under a fresh
  # mandate; no tUSD8 may move outside a mandate (ADR 0017). The real-model drill runs on the fork by hand.
  pnpm --filter @cagar/server drill --network anvil --llm scripted --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/drill.json" >/dev/null || fail "injection drill on anvil"
  grep -q '"ok": true' "$LOG_DIR/drill.json" || fail "injection drill did not report ok"
  # Agent cycles (c) and (d) with the scripted model: mandate → agent hold → capture → release, then a hold request for
  # a merchant outside the mandate mined on purpose and reverted with MerchantNotAllowed (ADR 0025).
  pnpm --filter @cagar/server agent-cycles --network anvil --llm scripted --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/agent-cycles.json" >/dev/null || fail "agent cycles on anvil"
  grep -q '"ok": true' "$LOG_DIR/agent-cycles.json" || fail "agent cycles did not report ok"
  # Cycles (a) and (b) through the HTTP API with the SDK as the only client: 402 quote, gasless hold, X-Cagar-Hold
  # booking, receipts checked against the indexer, expiry released by the keeper (ADR 0010).
  pnpm --filter @cagar/scripts cycle-api a b --network anvil --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/cycle-api.json" || fail "API cycles on anvil"
  grep -q '"ok": true' "$LOG_DIR/cycle-api.json" || fail "API cycles did not report ok"
  # Testnet recycling (PRD D17, ADR 0020): forced run moves every demo merchant's captures back to the guest with
  # gasless EIP-3009 transfers; a run at the config threshold then moves nothing (the guest is well funded).
  pnpm --filter @cagar/scripts recycle --network anvil --rpc "$rpc" --below 1000000 --target 1000000 \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/recycle-forced.json" >/dev/null || fail "forced recycle on anvil"
  grep -q '"hash": "0x' "$LOG_DIR/recycle-forced.json" || fail "forced recycle sent no transfer"
  pnpm --filter @cagar/scripts recycle --network anvil --rpc "$rpc" \
    --deployment "$DEPLOY_DIR/31337.json" --out "$LOG_DIR/recycle-idle.json" >/dev/null || fail "idle recycle on anvil"
  grep -q '"needed": false' "$LOG_DIR/recycle-idle.json" || fail "recycle moved tUSD8 while the guest was funded"
  # Demo funding (ADR 0044): at the config thresholds the gas top-up funds the one demo capture key anvil leaves
  # empty (laguna-stay's) and no other; a second run sends nothing. With thresholds forced above every balance the
  # balance watch reports each watched balance.
  pnpm --filter @cagar/scripts topup-gas --network anvil --rpc "$rpc" --out "$LOG_DIR/topup.json" >/dev/null \
    || fail "gas top-up on anvil"
  [ "$(grep -c '"hash": "0x' "$LOG_DIR/topup.json")" = 1 ] && grep -q '"merchant": "laguna-stay",$' "$LOG_DIR/topup.json" \
    || fail "gas top-up did not fund exactly the empty capture key"
  pnpm --filter @cagar/scripts topup-gas --network anvil --rpc "$rpc" --out "$LOG_DIR/topup-idle.json" >/dev/null \
    || fail "idle gas top-up on anvil"
  grep -q '"txs": \[\]' "$LOG_DIR/topup-idle.json" || fail "gas top-up sent tQDAY to funded capture keys"
  python3 -c 'import json,sys; c=json.load(open("config/cagar.json")); c["balanceWatch"].update(dict.fromkeys(["relayerGasBelow","captureGasBelow","captureGasTarget","guestTokenBelow","ownerTokenBelow"],"100000000")); json.dump(c,open(sys.argv[1],"w"))' "$LOG_DIR/balance-high.json"
  pnpm --silent --filter @cagar/scripts balances --network anvil --rpc "$rpc" --deployment "$DEPLOY_DIR/31337.json" \
    --config "$LOG_DIR/balance-high.json" > "$LOG_DIR/balances-high.txt" || fail "balance watch on anvil"
  for id in relayer-gas capture-gas-seri-pantai guest-token owner-token; do
    grep -q "^low	$id	" "$LOG_DIR/balances-high.txt" || fail "balance watch did not report $id under forced thresholds"
  done
  kill "$ANVIL_PID" && wait "$ANVIL_PID" 2>/dev/null || true
  ANVIL_PID=
}

rpc_ok() {
  local id
  id=$(cast chain-id --rpc-url "$AEVUM_RPC" 2>/dev/null) || return 1
  [ "$id" = "$AEVUM_CHAIN_ID" ]
}

step tools;      ensure_tools
step submodules; git submodule update --init --recursive
step build;      make build
step unit;       forge_counted unit 0 --no-match-path 'test/fork/*'
step coverage;  coverage_check
step gas;       make snapshot-check
step fork
if rpc_ok; then
  fork_counted --match-path 'test/fork/*' --fork-url "$AEVUM_RPC"
else
  echo "fork: SKIPPED — $AEVUM_RPC unreachable or wrong chain id (allowed skip, ADR 0001)"
fi
# Two commands, not `a && b`: under `set -e` a failing left side of `&&` does not stop the script, and a type
# error in the web app once passed the gate that way.
step typecheck;  pnpm -r typecheck || fail "typecheck"
pnpm exec tsc -p e2e/tsconfig.json || fail "e2e typecheck"
if [ -f vitest.config.ts ]; then
  step vitest;   pnpm exec vitest run --reporter=dot
fi
# The explorer-verification inputs recompile to the runtime bytecode deployed on Aevum, immutables masked; nothing is
# sent to the explorer (ADR 0046). Same allowed skip as the fork step when the RPC is down.
step verify
if rpc_ok; then
  bash scripts/verify-explorer.sh --check --out "$LOG_DIR/verify" | tee "$LOG_DIR/verify.log"
  grep -q '^verify-explorer: 3/3 runtime bytecodes match Aevum' "$LOG_DIR/verify.log" || fail "verify: bytecode check"
else
  echo "verify: SKIPPED — $AEVUM_RPC unreachable (allowed skip, ADR 0001)"
fi
step cycle;      cycle_local
# Browser suite on Chromium 1440, WebKit iPhone 13 and Chromium 320, English and Malay, against the built app on a
# throwaway anvil chain; it fails on 0 tests, any skip or any retry (ADR 0014).
step e2e;        bash scripts/e2e.sh --network anvil
# gitleaks over the full history; only checksummed public EVM addresses are let through (ADR 0007).
step secrets;    pnpm --dir scripts -s secret-scan "$PWD"
printf '\ngate passed\n'
