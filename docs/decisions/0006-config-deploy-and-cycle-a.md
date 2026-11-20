# 0006 — One config file, a config-driven deploy and the cycle (a) script

Date: 2026-11-20 · Status: accepted

## Context

The demo needs fixed values (hold amount, capture items, hold length, mandate limits, three demo merchants) that
the owner may change without touching code, and the same contracts must deploy to an empty anvil chain, a local
fork of Aevum testnet and Aevum testnet itself. Before anything goes to Aevum, one full guest cycle (authorize →
two itemised captures → release) must run against the real tUSD8 on a fork.

## Decision

- **`config/cagar.json` holds every changeable value**: token decimals, networks (chain id, RPC, explorer, tUSD8
  address, pinned contract addresses once deployed), the public addresses of each role, the three demo merchants,
  the guest hold, the capture items with English and Malay labels, the demo mandate limits and the cycle (a) plan.
  Amounts are decimal strings in tUSD8. Keys never go in the file; each address names the `.env` variable that signs
  for it on a non-local network. `scripts/lib/config.ts` validates the file (checksummed addresses, positive amounts,
  both labels, unique ids, references that exist) and tests check the rules, never the owner's values.
- **Two address sets.** `aevum` is the fresh testnet wallets (ADR 0002). `local` is anvil's public default accounts,
  used by both `make anvil` and `make fork`, so local runs need no secrets. `Deploy.s.sol` refuses any anvil account
  as a merchant address outside local chains.
- **`contracts/script/Deploy.s.sol`** picks the network by chain id (44005, 440050, 31337, otherwise stops), uses the
  configured tUSD8 (or a MockUSD8 on 31337 only), deploys `MerchantRegistry` owned by the deployer, then `HoldVault`
  (which creates `MandateBook`), and registers every configured merchant in the same broadcast. With
  `CAGAR_DEPLOYMENT_OUT` it writes the addresses and start block as JSON; `make deploy-*` write
  `state/deployments/<chainId>.json` (ignored by git). Aevum addresses are copied into the config when the contracts
  are deployed there, so the app and scripts read one place. The kit's Checkout deploy moved to
  `DeployCheckout.s.sol` (`make deploy-checkout-local`) until the kit app is replaced.
- **`itemsHash` = `keccak256(abi.encode((string label, uint256 amount)[]))`**, with the English label as the
  canonical text and amounts in base units. Anyone holding the receipt lines can recompute it with any ABI encoder and
  compare it with the `Captured` event. The SDK will own this function.
- **`scripts/cycle-a.ts`** (workspace package `@cagar/scripts`) runs cycle (a): the guest signs EIP-3009
  `ReceiveWithAuthorization` with the nonce bound to the terms (checked against `HoldVault.authorizationNonce`), the
  relayer submits it as a legacy transaction, the merchant's capture key captures each configured receipt, then
  releases the rest. It checks the hold record and that guest and payout balances moved by exactly the captured total,
  and prints addresses, amounts and tx hashes only.
- **The gate runs cycle (a) on a throwaway anvil chain** (random port, MockUSD8) after the unit tests, so a change to
  the config, deploy script, ABI or encoding that breaks the cycle fails CI without needing the public RPC.

## Consequences

- Changing a demo value is a config edit; the deploy test and the config tests read the config, so they follow it.
- The contracts are not upgradeable: registering a merchant later is a registry transaction by the deployer, not a
  redeploy. A defective contract means deploying a new version and updating the config and CHANGELOG.
- Merchant capture keys pay their own gas for `capture` and `release` (the relayer pays only for the calls in PRD
  D6); on Aevum they need a small tQDAY balance.

## Rollback

Revert this commit: the contracts are untouched; `Deploy.s.sol` returns to the kit's Checkout deploy and the gate
loses the cycle step. Any fork or anvil deployment is disposable.
