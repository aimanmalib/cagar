# 0002 — Testnet wallets and where secrets live

Date: 2026-11-20 · Status: accepted

## Context

Cagar signs on behalf of several roles: the gasless relayer, a demo guest (so judges need no wallet), the owner of
a demo agent mandate, the agent itself, and three demo merchants that each have a capture key and a quote signer.
The contracts are deployed once and cannot be upgraded, so the deployer key matters most.

## Decision

- Every role gets a fresh wallet that only ever exists on QDay Aevum testnet or a local fork. No key is reused
  from another project and none holds anything of value.
- Raw keys live only in `.env` at the repository root (mode 0600, ignored by git). `.env.example` lists the
  variable names with empty values.
- The deployer is an encrypted Foundry keystore at the fixed path `keystore/deployer` (ignored by git) with its password in
  `keystore/deployer.password` (0600), so `forge script` reads `--keystore` / `--password-file` and the key never appears in a
  command line or shell history.
- Each merchant has three separate keys: identity/payout, capture key (capture and release), quote signer (signs
  `HoldQuote`). A leaked quote signer cannot capture funds, and a leaked capture key cannot invent quotes.
- Scripts print only public addresses, balances and transaction hashes.
- Local fork and anvil runs use anvil's public default keys and need no `.env`.

## Consequences

- A fresh clone cannot reach Aevum testnet until someone fills `.env`; `demo/run.sh` covers the no-secrets path.
- Losing `keystore/` means deploying new contracts from a new deployer (the old ones keep working).

## How to undo

Generate new wallets with `cast wallet new`, replace the values in `.env`, re-import the deployer keystore, and
re-register merchants (or redeploy) with the new addresses. Old testnet wallets can simply be abandoned.
