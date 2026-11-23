# 0025 — Agent cycles and the injection drill on Aevum testnet

Date: 2026-11-23 · Status: accepted

## Context

PRD H2 asks for four cycles on Aevum testnet with transaction hashes: (a) guest hold, two captures, release;
(b) a hold that expires and is returned by the keeper; (c) the agent holds under a mandate and the merchant captures;
(d) the agent is stopped by the contract with a named revert. H3 asks for the injection drill (ADR 0017) to be
repeated there. (a) is done (ADR 0023). Three things differ from the local fork:

- Time cannot be moved forward and tUSD8 cannot be minted. The only tUSD8 outside the demo guest is the 3.00 the
  faucet gave the relayer; the only tQDAY is the relayer's.
- The relayer simulates every call and never sends one that would fail (ADR 0008). A refused agent hold therefore
  has a named error but no transaction hash.
- The drill and the agent smoke ran only on local chains.

## Decision

- **(b) is the keeper release already measured on the live site** (TEST-RESULTS "Live site on Aevum testnet"): a
  demo guest hold authorized through the page and released by the keeper 51 s after it expired. No new transaction.
- **Live mode for the in-process runs** (`smokeSetup(values, { live: true })`): on a non-local network the
  deployment defaults to the pinned addresses, nothing is minted, the relayer's clock is the wall clock, and
  `elapse(s)` waits until the chain's time has moved `s` seconds. Local behaviour is unchanged.
- **Funding**: the demo owner gets the relayer's 3.00 tUSD8 once (= `demoMandate.maxOpenExposure`, what the
  repeated-hold variant needs). It is a setup transfer like the gas transfers of ADR 0023 and is listed in
  `docs/TEST-RESULTS.md`. The owner needs no tQDAY: the mandate with its permit and every agent hold are relayed.
- **Drill on Aevum** (`drill --network aevum --modes compromised`): the six variants with the tool guard off, so the
  contract is the check being shown. The guard is the same code on every chain and was run on the fork (ADR 0017).
  Before each run the owner must hold the exposure cap; after each run the holds it placed are released by the
  merchant's capture key (`server/src/drill/release.ts`), so the next run starts from the same balance instead of
  waiting for expiry. A capture key without gas leaves its hold to the keeper.
- **Cycles (c) and (d) in `server/src/agent-cycles.ts`** (`pnpm --filter @cagar/server agent-cycles`), values in
  `config/cagar.json` → `agentCycles`:
  - (c) fresh demo mandate with permit (relayed), the agent given `agentCycles.task` places the hold with the guard
    on, the merchant captures `agentCycles.captures` and releases the rest. Balances are checked on chain.
  - (d) under the same mandate the agent signs a request for `agentCycles.outsideMerchant`. The script simulates it
    (must fail with `MerchantNotAllowed`), then sends it from the relayer key with the fixed gas limit
    `agentCycles.revertGas` and no estimate, so it is mined with status 0. The error name is read back by replaying
    the same call on the state of the block before, and must equal the simulated one. No hold opens and no tUSD8
    moves.
- **The failing transaction is sent only by this operator script**, never by the public relayer: an HTTP endpoint
  that broadcasts calls known to fail would let any visitor spend the relayer's gas.
- **CI** runs `agent-cycles --network anvil --llm scripted` in `scripts/gerbang-ujian.sh` after the drill. The Aevum
  runs use the real model and are run by hand; their numbers go to `docs/TEST-RESULTS.md`.

## Consequences

- H2 has a transaction hash for every cycle, including a reverted one whose error anyone can reproduce with
  `eth_call` at the previous block.
- The drill on Aevum shows only the compromised mode. Its pass condition is unchanged: 0 tUSD8 outside the mandate.
- Each Aevum drill run costs one mandate transaction, plus the holds and releases of the repeated-hold variant;
  (c)+(d) cost five transactions. All gas comes from the relayer and Seri Pantai's capture key.

## How to undo

Delete `server/src/agent-cycles.ts`, `server/src/drill/release.ts`, the `agent-cycles` script in
`server/package.json`, the `agentCycles` block in `config/cagar.json` with its type and checks in
`scripts/lib/config.ts`, and the agent-cycles step in `scripts/gerbang-ujian.sh`. Revert the `live` option in
`server/src/smoke-lib.ts` and the `--modes` option and live branches in `server/src/drill.ts`; local runs do not use
them. Transactions already on Aevum stay there.
