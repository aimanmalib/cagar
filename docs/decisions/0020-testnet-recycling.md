# 0020 — Testnet recycling (`scripts/recycle.ts`)

Date: 2026-11-21 · Status: accepted

## Context

PRD D17: the demo runs on a faucet drip (a few tUSD8 for the demo guest). Every guest hold the host board charges moves
tUSD8 from the demo guest to a demo merchant's payout address, so the guest slowly runs dry during judging. PRD D15
forbids transactions made only to create volume, so money may move back only when the guest actually needs it.

## Decision

- **Threshold, not a schedule.** `scripts/recycle.ts` reads the demo guest's balance; at or above
  `recycle.guestBelow` it plans nothing and sends nothing. Below it, it tops the guest up to `recycle.guestTarget`,
  taking from demo merchants (`merchants[].demo`) in config order, never more than a merchant holds. The planning is a
  pure function (`scripts/lib/recycle.ts`) with unit tests on fixed fixtures.
- **Gasless for merchants.** Each payout key signs an EIP-3009 `transferWithAuthorization` (tUSD8 domain, random
  nonce, valid for `recycle.signatureSeconds`); the relayer key submits it as a legacy transaction. Merchants need no
  tQDAY, so the faucet drip goes to the relayer and the guest only. The payout address is the merchant identity
  address (ADR 0002), so the signer is `<merchant env>_PRIVATE_KEY`; `signerFor` refuses a key that does not derive to
  the configured payout.
- **Operator script, not a relayer route.** The public relayer allowlist (ADR 0008) stays at its five calls: recycling
  is run by hand (or by a cron the operator adds), never through HTTP.
- **Checked on chain.** After sending, the script checks that the guest received exactly the planned total and each
  payout paid exactly its share; it prints addresses, amounts and tx hashes only. `--dry-run` prints the plan.
  `--below` / `--target` override the config amounts so the gate can force a run on a throwaway chain.
- **Gate:** on anvil after the other cycles, a forced run must send at least one transfer, and a run at the config
  threshold (the guest is funded) must report `"needed": false`.

## Consequences

- The script needs only the token address: on Aevum it runs before the contracts are deployed.
- A shortfall (merchants hold less than the guest lacks) is reported, not an error; the operator asks the faucet again.

## How to undo

Delete `scripts/recycle.ts`, `scripts/lib/recycle.ts` and its test, the `recycle` block in `config/cagar.json` and its
type and checks in `scripts/lib/config.ts`, the `recycle` script in `scripts/package.json`, the
`transferWithAuthorization` line in `scripts/lib/holds.ts` and the two recycle steps in `scripts/gerbang-ujian.sh`.
