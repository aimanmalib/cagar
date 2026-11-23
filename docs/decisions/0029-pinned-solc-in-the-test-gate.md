# 0029 — The test gate fetches the pinned Solidity compiler itself

Date: 2026-11-23 · Status: accepted

## Context

A CI run of `scripts/gerbang-ujian.sh` on commit `70b1b6d` failed before compiling anything: `forge build` could not
reach `https://binaries.soliditylang.org/linux-amd64/list.json` ("Address family not supported by protocol"). The
same commit passed minutes earlier. forge downloads that list, then the compiler, on a machine without a cached
`solc`, with no retry of its own, so one failed request on the runner turns the whole gate red.

## Decision

- `ensure_tools` downloads the exact compiler build pinned in `contracts/foundry.toml` (`solc 0.8.24+commit.e11b9ed9`)
  with `curl --retry 5 --retry-all-errors`, checks its SHA-256 (from the official `list.json`), and exports
  `FOUNDRY_SOLC` to that file. Every forge call in the gate (build, tests, coverage, local deploy) then uses it and
  never asks the network for compilers.
- A cached copy is reused only while its checksum still matches; otherwise it is fetched again.
- The gate fails if `contracts/foundry.toml` stops pinning `0.8.24`, so a compiler bump must update both places.

## How to undo

Remove the `SOLC_*` variables and the compiler block in `ensure_tools`; forge goes back to installing `solc` itself.
