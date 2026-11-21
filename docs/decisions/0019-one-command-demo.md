# 0019 — One-command local demo (`demo/run.sh`)

Date: 2026-11-21 · Status: accepted

## Context

PRD D13 and M3 ask for a fallback a judge can run with Docker alone if the live site, the Aevum RPC or the explorer
is down: a local fork of Aevum testnet, the contracts deployed, the app running, no real key. The browser suite
(`scripts/e2e.sh`, ADR 0014) already does this on the host, but it needs Node, pnpm, Foundry and the Playwright
browsers installed.

## Decision

- **One image, one container** (`Dockerfile`): Node 22 (pinned by digest), the Foundry release and checksum that the
  gate pins, the workspace installed from the lockfile, contracts compiled and the app built for the `fork` network.
  Its entrypoint `demo/start.sh` starts anvil forking Aevum testnet (chain id `networks.fork.chainId`, one block a
  second), deploys with `make deploy-fork` (from a random address nobody holds a key for), funds the demo guest and the
  demo owner on the fork with `make deal`, and runs `next start` with the indexer, the keeper and the scripted agent
  model. One container means one thing to stop and remove; `docker stop` ends the app (PID 1) and anvil with it.
- **`demo/run.sh`** builds the image (`docker build`, or `CAGAR_DOCKER_BUILD`; `CAGAR_DEMO_IMAGE` reuses an image),
  fetches the contract submodules when they are missing in a git checkout, picks the first free port from
  `demoRun.firstPort`, publishes the fork's RPC on `demoRun.chainPort` only if that port is free (the browser wallet's
  "Local fork" network expects it; the demo guest needs no wallet), waits up to `demoRun.readySeconds` for the indexer,
  and removes the container on exit, Ctrl+C or failure. State lives on a tmpfs, so nothing is left on disk or in a
  volume. `--check` stops after `GET /` returns 200; that is how the script is tested.
- **Limits for one person.** The visitor limits in `config/cagar.json` protect the shared relayer on the live site.
  The demo serves one person on a private chain, so `demoRun.overrides` (dotted paths, e.g.
  `relayer.demoGuestPerIpPerDay`) raises them in a copy of the config inside the container. A path that does not exist
  stops the start (`scripts/lib/demo-config.ts`), and a unit test checks every path against the real config.
- **linux/amd64 only**: the pinned Foundry tarball and checksum are amd64. Docker on Apple silicon runs it under
  emulation. Adding an arm64 build means a second pinned checksum.
- **Not in the gate.** Building a 2.4 GB image and forking the public RPC on every gate run costs minutes for a path
  that changes rarely; the steps it runs (deploy-fork, deal, the app on the fork) are the ones the browser suite runs.
  It is checked by hand from a fresh clone when the Dockerfile, `demo/` or the deploy targets change
  (`docs/TEST-RESULTS.md`).

## Consequences

- A judge needs Docker, `curl` and an internet connection; the first build takes a few minutes, later starts ~20 s.
- The demo uses anvil's public test accounts on the fork; nothing it does reaches Aevum testnet.
- The live deployment (A2) will need its own slimmer image target; this one carries dev dependencies and Foundry.

## How to undo

Delete `Dockerfile`, `.dockerignore`, `demo/`, `scripts/lib/demo-config.ts` and its test, and the `demoRun` block in
`config/cagar.json`. Nothing else reads them.
