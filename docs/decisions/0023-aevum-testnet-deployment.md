# 0023 — Aevum testnet deployment

Date: 2026-11-23 · Status: accepted

## Context

Until now every cycle ran on a local fork of Aevum testnet. The faucet funded only two wallets: the relayer
(about 1 tQDAY and 3 tUSD8) and the demo guest (2 tUSD8 and a little tQDAY). Every other role's wallet (ADR 0002) started empty. Two of
them must send transactions themselves: the deployer creates the contracts, and each merchant's capture key sends
`capture` and `release` (the relayer does not relay these, by design, ADR 0008). The contracts cannot be upgraded.

## Decision

- **Deploy once with `make deploy-aevum`** from the encrypted deployer keystore, as legacy transactions. A dry run
  against the real RPC estimated 6,165,476 gas (0.0062 tQDAY at 1 gwei); the five transactions used 4,712,938 gas.
- **Pin the addresses in `config/cagar.json`** (`networks.aevum.contracts`, with `startBlock` at or before the
  first deploy block). Pinned addresses win over `state/deployments/` (`deploymentFor`), so the hosted app, the SDK
  scripts and a fresh clone all read the same contracts without local state.
- **Commit Foundry's record** `contracts/broadcast/Deploy.s.sol/44005/run-latest.json`. It holds public data
  only (addresses, calldata, receipts) and lets anyone check which bytecode was deployed. The timestamped copies and
  lock files are ignored. `scripts/lib/aevum-deployment.test.ts` fails when the pinned addresses differ from the
  record, a recorded transaction failed or was not legacy, or `docs/TEST-RESULTS.md` stops citing a deploy transaction.
- **Gas for other roles comes from the relayer's faucet balance**, in small amounts and only for a role that is
  about to act: 0.02 tQDAY to the deployer (about 3× the estimate) and 0.01 tQDAY to Seri Pantai's capture key
  (about 30 captures at the measured ~100,000 gas). The transfers are listed in `docs/TEST-RESULTS.md`. They are
  setup, not traffic: no other transactions were sent (PRD D15). The demo owner, the other capture keys and the
  agent get gas the same way when their cycle is run, and never more than that cycle needs.

## Consequences

- Cycle (a) passed on Aevum through the HTTP API (TEST-RESULTS "Deploy and cycle (a) on Aevum testnet").
- The relayer's balance is the only tQDAY source. It is watched by the existing `relayer_out_of_gas` path; a refill
  needs the owner to use the faucet again.
- The demo guest went from 2.00 to 1.65 tUSD8. `scripts/recycle.ts` (ADR 0020) returns captures when it drops below
  `recycle.guestBelow`.

## How to undo

A defect in a contract means deploying a new version: `make deploy-aevum` again, replace
`networks.aevum.contracts` in `config/cagar.json` and the committed `run-latest.json` (the test keeps them
matched), and add a CHANGELOG entry that names the old and new addresses. Holds in the old vault still capture,
release and expire there. To go back to fork-only development, set `networks.aevum.contracts` to `null`.
