#!/usr/bin/env bash
# fork-rpc-flake.sh <forge test log>: exit 0 when the log has at least one failing test and every failing test
# failed because a request to the fork RPC did not complete (connection reset, refused or closed, timeout, HTTP
# send error). Exit 1 when any failure has another cause, or when no failing test is listed (ADR 0036).
set -euo pipefail
log=${1:?usage: fork-rpc-flake.sh <forge test log>}
fails=$(grep -F '[FAIL' "$log" || true)
[ -n "$fails" ] || exit 1
transport='database error: .*(HTTP request .* failed|error sending request|connection (reset|refused|closed)|timed out)'
! grep -vE "$transport" <<<"$fails" >/dev/null
