#!/usr/bin/env bash
# Source verification of MerchantRegistry, HoldVault and MandateBook on the Aevum testnet explorer (ADR 0046).
#
#   scripts/verify-explorer.sh [--out DIR]           write the standard JSON input and constructor arguments of the
#                                                    three contracts to DIR (default state/verify); no network
#   scripts/verify-explorer.sh --check [--out DIR]   also compile each input with solc 0.8.24 and compare the runtime
#                                                    bytecode with eth_getCode on Aevum (reads the RPC only)
#   scripts/verify-explorer.sh --hantar              submit the three contracts to the explorer's verification API;
#                                                    refuses while the source repository is not public (PRD D14)
#
# Addresses come from config/cagar.json networks.aevum, constructor arguments from the Aevum deploy broadcast,
# compiler settings from contracts/foundry.toml (solc 0.8.24, shanghai, 200 optimizer runs).
# Needs forge and cast (Foundry), pnpm with the workspace installed, and solc 0.8.24 for --check
# (SOLC=/path/to/solc, else FOUNDRY_SOLC, else Foundry's svm copy, else solc on PATH). Written for bash 3.2 and up.
set -euo pipefail
CALLER=$PWD
cd "$(dirname "$0")/.."
ROOT=$PWD

SOLC_VERSION=0.8.24
EVM_VERSION=shanghai
OPTIMIZER_RUNS=200
CHAIN_ID=44005
BROADCAST="$ROOT/contracts/broadcast/Deploy.s.sol/$CHAIN_ID/run-latest.json"
CONFIG="$ROOT/config/cagar.json"

mode=show
out="$ROOT/state/verify"
while [ $# -gt 0 ]; do
  case $1 in
    --show-standard-json-input) mode=show ;;
    --check) mode=check ;;
    --hantar) mode=submit ;;
    --out) out=${2:?--out needs a folder}; shift ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
case $out in /*) ;; *) out="$CALLER/$out" ;; esac

die() { echo "verify-explorer: $*" >&2; exit 1; }
for tool in forge cast pnpm; do command -v "$tool" >/dev/null || die "$tool not found on PATH"; done
grep -q "^solc_version = \"$SOLC_VERSION\"$" contracts/foundry.toml || die "contracts/foundry.toml no longer pins solc $SOLC_VERSION"
grep -q "^evm_version = \"$EVM_VERSION\"$" contracts/foundry.toml || die "contracts/foundry.toml no longer targets $EVM_VERSION"
grep -q "^optimizer_runs = $OPTIMIZER_RUNS$" contracts/foundry.toml || die "contracts/foundry.toml no longer sets $OPTIMIZER_RUNS runs"

helper() { pnpm --silent --filter @cagar/scripts verify-explorer "$@"; }
config_value() { node -e 'const c=require(process.argv[1]); console.log(process.argv[2].split(".").reduce((o,k)=>o[k],c))' "$CONFIG" "$1"; }

explorer=$(config_value networks.aevum.explorer)
rpc=${AEVUM_RPC:-$(config_value networks.aevum.rpc)}
repo=$(config_value web.repoUrl)

plan=$(helper plan --config "$CONFIG" --broadcast "$BROADCAST") || die "the broadcast and config/cagar.json disagree"
[ "$(printf '%s\n' "$plan" | grep -c .)" = 3 ] || die "expected 3 contracts in the plan"

if [ "$mode" = submit ]; then
  # The explorer would publish the source; that waits until the repository itself is public (PRD D14).
  slug=${repo#https://github.com/}
  visibility=$(curl -fsS --retry 3 "https://api.github.com/repos/$slug" 2>/dev/null \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).private===false?"public":"private")}catch{console.log("private")}})' \
    || echo private)
  [ "$visibility" = public ] || die "$repo is not public yet; nothing was sent (PRD D14)"
fi

mkdir -p "$out"
solc=
if [ "$mode" = check ]; then
  for candidate in "${SOLC:-}" "${FOUNDRY_SOLC:-}" "$HOME/.svm/$SOLC_VERSION/solc-$SOLC_VERSION" \
    "$HOME/.local/share/svm/$SOLC_VERSION/solc-$SOLC_VERSION" "$(command -v solc || true)"; do
    if [ -n "$candidate" ] && [ -x "$candidate" ] && "$candidate" --version | grep -q "Version: $SOLC_VERSION+"; then
      solc=$candidate
      break
    fi
  done
  [ -n "$solc" ] || die "solc $SOLC_VERSION not found (set SOLC=/path/to/solc-$SOLC_VERSION)"
fi

failed=0
while IFS="$(printf '\t')" read -r name address target args; do
  [ -n "$name" ] || continue
  common="$address $target --constructor-args 0x$args --compiler-version $SOLC_VERSION --evm-version $EVM_VERSION"
  common="$common --num-of-optimizations $OPTIMIZER_RUNS --chain $CHAIN_ID --verifier blockscout --verifier-url $explorer/api/"
  if [ "$mode" = submit ]; then
    echo "$name $address: submitting to $explorer"
    # shellcheck disable=SC2086 # $common is a list of plain words without spaces inside any of them
    (cd contracts && forge verify-contract $common --watch) || failed=1
    continue
  fi
  input="$out/$name.standard-json-input.json"
  # shellcheck disable=SC2086
  (cd contracts && forge verify-contract $common --show-standard-json-input) > "$input" || die "$name: forge could not build the input"
  printf '0x%s\n' "$args" > "$out/$name.constructor-args.txt"
  echo "$name $address: $input"
  if [ "$mode" = check ]; then
    code="$out/$name.onchain.hex"
    attempt=1
    until cast code "$address" --rpc-url "$rpc" > "$code"; do
      [ "$attempt" -lt 3 ] || die "$name: eth_getCode failed 3 times on $rpc"
      attempt=$((attempt + 1)); sleep 5
    done
    helper compare --input "$input" --target "$target" --onchain "$code" --solc "$solc" || failed=1
  fi
done <<EOF
$plan
EOF

[ "$failed" = 0 ] || die "at least one contract did not match or verify"
case $mode in
  show) echo "verify-explorer: inputs written to $out; nothing was sent to $explorer" ;;
  check) echo "verify-explorer: 3/3 runtime bytecodes match Aevum; nothing was sent to $explorer" ;;
  submit) echo "verify-explorer: 3 contracts submitted to $explorer" ;;
esac
