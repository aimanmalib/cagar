# 0003 — HoldVault and MerchantRegistry (guest holds)

Date: 2026-11-20 · Status: accepted

## Context

The product spec fixes the contract surface: a merchant registry owned by the deployer, and a vault where a payer
authorizes a hold with an EIP-3009 `ReceiveWithAuthorization`, the merchant captures it in itemised parts before
expiry, and the rest returns to the payer on release or after expiry. The contracts cannot be upgraded, so the open
choices below are recorded before the first deployment. Agent holds (`MandateBook`, `authorizeByAgent`) come next and
build on the same vault.

## Decision

- `holdId = keccak256(abi.encode(merchant, merchantRef))`; a second authorize for the same pair reverts `HoldExists`.
- The payer signs `nonce = keccak256(abi.encode(holdId, payer, amount, expiresAt))` with `to` = the vault, so a relayer
  cannot change merchant, reference, amount or expiry. `to` must be the vault because tUSD8's
  `receiveWithAuthorization` only accepts the payee as caller.
- Capture needs: the merchant's current `captureKey` as caller, an active merchant, `now < expiresAt`, a non-zero
  amount and `captured + amount <= authorized`. A capture that uses up the hold closes it.
- Release by the `captureKey` is allowed at any time, also after expiry and while the merchant is inactive, so a
  payer's money is never stuck behind a switched-off merchant. `releaseExpired` is open to anyone once
  `now >= expiresAt` (the same boundary at which capture stops).
- Switching a merchant off (`setActive(false)`) blocks new holds and captures. It is the registry owner's only lever;
  the owner has no way to move held money.
- Errors from the spec used here: `HoldExists, UnknownMerchant, MerchantInactive, NotCaptureKey, HoldExpired,
  HoldNotExpired, ExceedsRemaining, HoldClosed`. Added: `UnknownHold`, `ZeroAmount`, `ZeroAddress` (vault) and
  `MerchantExists`, `EmptyName` (registry). A merchant is registered once; key rotation is a later version.
- `_onSettled(mandateId, amount)` is an internal hook that fires on every capture and release, so agent holds can
  lower their mandate's open exposure without changing the settle paths.
- OpenZeppelin `ReentrancyGuard` (storage based, not transient) on every state-changing vault function; state is
  written before each token call.

## Known limits

- Anyone with their own signed tUSD8 authorization can open a hold on a `(merchant, merchantRef)` pair first and so
  block that reference. It costs them the held amount until the merchant releases it. Merchants should issue
  unguessable references (the app uses random 32-byte values).
- Linter notes left as they are: `block-timestamp` (expiry is minutes to days; a few seconds of validator drift does
  not matter) and `reentrancy-no-eth` on the token call inside `authorizeWithReceive` (already inside `nonReentrant`,
  the hold is written before the call).

## How to undo

Nothing is deployed yet. After deployment the contracts are immutable: a change means deploying a new vault (and
registry if needed), pointing `config/cagar.json` at the new addresses and noting it in `CHANGELOG.md`. Holds in the
old vault still settle or expire there.
