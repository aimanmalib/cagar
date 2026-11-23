# 0036 — The test gate retries the fork suite when only the RPC dropped requests

Date: 2026-11-23 · Status: accepted

## Context

A CI run of `scripts/gerbang-ujian.sh` on commit `3717d8d` failed in the fork step only: four of the seven fork
tests stopped with `database error: failed to get storage … MPP HTTP request to https://rpc-test.qday.info/ failed
… connection reset`. The RPC had answered the reachability check a moment earlier, and the same commit's fork suite
passed 7 of 7 when run again. The previous six CI runs of the gate passed. The failure said nothing about the
contracts; one reset connection on the public testnet RPC was enough to turn the gate red.

## Decision

- `scripts/fork-rpc-flake.sh <log>` reads a forge log and exits 0 only when at least one test failed and every
  failing test failed on an RPC transport error (`database error:` followed by an HTTP send failure, a reset,
  refused or closed connection, or a timeout).
- The fork step (`fork_counted`) runs the fork suite again, after `FORK_RETRY_WAIT` seconds, only in that case, up
  to `FORK_ATTEMPTS` runs (3). A failure on a test's own assertion fails the gate at once, without a retry. If the
  RPC drops requests on every run, the gate fails; it does not count that as the allowed skip from ADR 0001.
- `scripts/lib/fork-rpc-flake.test.ts` checks the classifier with fixture lines in the shape forge printed.

## How to undo

Call `forge_counted fork 0 …` for the fork step again and delete `fork_counted`, `scripts/fork-rpc-flake.sh`, its
test and the two `FORK_*` variables.
