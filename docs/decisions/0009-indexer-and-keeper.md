# 0009 — Polling indexer on SQLite and an in-process keeper

Date: 2026-11-21 · Status: accepted

## Context

The app needs live numbers (holds, captures, expiry releases) for the judge path, a receipt per hold and an
activity feed, and expired holds must go back to the payer without anyone pressing a button (PRD D11, target H6:
released within 2 minutes of expiry). The public Aevum RPC has no WebSocket and answers `eth_getLogs` for at most
1,000 blocks per call. Reading the chain on every page view would hit the same limits and be slow.

## Decision

- **Polling indexer, events as the only stored truth.** `server/src/indexer/` polls over HTTPS every
  `indexer.pollSeconds`, reads `HoldVault` and `MandateBook` logs in chunks of at most `indexer.chunkBlocks` from the
  deployment block, and only up to `head − indexer.confirmations`. Each poll re-reads the last
  `indexer.rescanBlocks` blocks and replaces everything stored from that block up in one transaction, so a short
  reorg cannot leave a stale event. Hold and mandate state (open holds, captured sums, expired-release counts) is
  computed from the event rows by SQL; there is no derived table to fall out of step after a replace.
- **SQLite through Node's built-in `node:sqlite`.** No native module to build in CI or in the Docker image. Node 22
  prints an "experimental" warning for it; the API we use (`DatabaseSync`, prepared statements, transactions) is
  small. Default file `state/indexer/<chainId>.sqlite` (ignored by git), or `CAGAR_DB`. The store is scoped to
  chain id + vault address: pointing it at a new deployment starts it empty.
- **Keeper calls the relayer, not the chain.** Every `keeper.intervalSeconds` it lists open holds whose expiry is at
  or before the latest block's time and calls `relayer.releaseExpired(holdId)`: the same idempotency keys, daily cap,
  simulation, nonce queue and legacy transactions as the public route, minus the per-IP limit (the keeper is not a
  visitor). A replay, `HoldClosed`, `HoldNotExpired` or an in-flight release counts as done. Any other failure fails
  the round; `keeper.alertAfterFailures` failed rounds in a row run `CAGAR_NOTIFY_CMD "<message>" warn` once (no
  shell). The command is set per server in `.env`; the repository names no host path.
- **One process.** `web/src/instrumentation.ts` starts the indexer + keeper inside the Next server when
  `CAGAR_WORKER=on`, so the keeper and the API routes share one relayer (one nonce queue). Shared instances live on
  `globalThis`, because Next may load the server package more than once. `GET /api/activity` returns counts and the
  newest `indexer.activityLimit` events from SQLite only.

## Consequences

- A reorg deeper than `rescanBlocks` below the confirmed cursor would not be corrected; Aevum testnet has not shown
  one, and the vault itself is the authority for every action (the relayer simulates before sending).
- Release latency = up to one keeper interval + one block + confirmations; measured 66 s on anvil with the config
  values (TEST-RESULTS). U1 measures H6 on Aevum.
- Tests: unit tests on a fake chain (chunking, confirmations, reorg replacement, scope reset), keeper (expiry by
  chain time, idempotent outcomes, alert once per streak), worker timing; `worker-smoke` on anvil in the gate.

## How to undo

Unset `CAGAR_WORKER` (or set it to anything but `on`): no loop runs and expired holds stay open until someone calls
`/api/relay/release-expired`. Deleting the SQLite file only costs a re-index from the deployment block. To remove the
feature, delete `server/src/indexer/`, `server/src/keeper/`, `server/src/worker*.ts`, the instrumentation file, the
activity route, the `indexer`/`keeper` config blocks and the gate's worker-smoke step.
