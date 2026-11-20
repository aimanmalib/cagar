# 0001 — Start from Aevum Starter Kit

Date: 2026-11-20 · Status: accepted

## Context

Cagar needs Shanghai-safe Foundry contracts, a gasless relayer, chunked log reads (the RPC caps `eth_getLogs` at
1,000 blocks) and a Next.js app wired to Aevum testnet (chain 44005). The official starter kit already has all of
these, MIT licensed, and the event organizers encourage building on it.

## Decision

- Copy the kit at commit `e87bcff10fbaffcc920df658b2fdf79b4586b277` without its git history. Keep its `LICENSE`
  unchanged and credit it in `NOTICE.md` (and later in the README).
- Keep `packages/aevum`, the `Makefile` fork/deploy targets, `tools/check-shanghai.mjs` and the relayer rails.
  The kit's `Checkout` contract stays only until the Cagar contracts replace it.
- Solidity libraries stay git submodules at the kit's pins: forge-std v1.9.6, OpenZeppelin Contracts v5.1.0.
- pnpm 12 instead of the kit's pnpm 10.8.1, so the lockfile matches the CI machine. pnpm 12 reads build-script
  approval and overrides from `pnpm-workspace.yaml`, so the kit's `package.json` `pnpm` block moved there.
- The kit's GitHub Actions workflow is not copied: tests run through `scripts/gerbang-ujian.sh` on Depot CI
  (`.depot/workflows/gerbang.yml`, generated from a shared CI template with its comments rewritten in English), which also pins Foundry v1.8.7 and gitleaks 8.30.1 by checksum.
- The gate counts tests itself from forge's summary line: 0 passed, any failure or an unexpected skip fails it.
  The one allowed skip is the fork suite when the public Aevum RPC does not answer with chain id 44005, because
  that is an outside service; the gate prints the skip.

## Consequences

Kit fixes upstream are not pulled in automatically; compare against the recorded commit when needed.

## How to undo

Remove the kit files and rebuild on a bare Foundry + Next.js layout; the recorded commit makes the diff exact.
