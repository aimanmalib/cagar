# 0004 — MandateBook and agent holds

Date: 2026-11-20 · Status: accepted

## Context

The product spec adds hold mandates for AI agents: an owner signs an EIP-712 `Mandate` that lets one agent place
holds on the owner's tUSD8 within limits, and the vault opens such a hold with `authorizeByAgent` from a merchant's
signed `HoldQuote` plus the agent's signed `HoldRequest`. An agent can only hold; capture and release stay with the
merchant's `captureKey`. The contracts are immutable, so the wiring and the open details are fixed here.

## Decision

- **Wiring.** `HoldVault` creates its `MandateBook` in its constructor (`mandates()`), so the book's `vault` is set
  once with no owner, no setter and no deployment-order step. Only the vault may call `reserve` (check limits and
  add exposure) and `settle` (lower exposure). The vault calls `settle` on every capture and release of a hold that
  has a mandate, including `releaseExpired`.
- **Ids and domains.** `mandateId` is the EIP-712 digest the owner signs (domain `Cagar MandateBook`, version `1`),
  so it is unique per chain and contract. Quotes and hold requests use the vault's domain (`Cagar HoldVault`, `1`).
  `merchants` is encoded as `keccak256(abi.encodePacked(address[]))`, as EIP-712 specifies for arrays.
- **Signature of `authorizeByAgent`.** The spec lists `(mandateId, quote, quoteSig, agentSig)`. The signed
  `HoldRequest` carries a `deadline`, which the contract needs to rebuild the digest, so it is passed as its own
  argument: `(mandateId, quote, quoteSig, requestDeadline, agentSig)`. No other change to the spec.
- **Check order** (first failure wins): quote deadline (`QuoteExpired`) → request deadline (`BadAgentSig`) → merchant
  registered (`UnknownMerchant`) → quote signed by the merchant's `quoteSigner` (`BadQuoteSig`) → mandate known
  (`UnknownMandate`) → not revoked (`MandateRevoked`) → `now <= validUntil` (`MandateExpired`) → agent signature
  well formed (`BadAgentSig`) and from the mandate's agent (`AgentMismatch`) → merchant in the list
  (`MerchantNotAllowed`) → `amount <= maxPerHold` (`OverPerHoldCap`) → `holdSeconds <= maxHoldSeconds`
  (`HoldTooLong`) → `openExposure + amount <= maxOpenExposure` (`OverExposureCap`) → the vault's own checks
  (`HoldExists`, `MerchantInactive`, …). The hold expires at `now + holdSeconds`; funds move with
  `transferFrom(owner → vault)` last.
- **Error placement.** Mandate errors are declared in `MandateBook` and bubble up unchanged through the vault; clients
  decode with both ABIs. `BadAgentSig` is declared in both contracts (same selector). Added outside the spec list:
  `UnknownMandate`, `MandateExists`, `BadOwnerSig`, `NotMandateOwner`, `BadMerchantList` (1 to 8 merchants),
  `InsufficientAllowance`, `SignatureExpired`, `NotVault`, `ZeroAddress`.
- **Permit.** `permitAndRegister` calls tUSD8 `permit(owner, vault, value, …)` inside `try`; if it fails (for
  example someone already submitted the same permit) the call continues only when the vault's allowance already
  covers `value`. `MockUSD8` gains an EIP-2612 `permit` on its existing `tUSD8`/`2` domain for local tests.
- **Revocation.** `revoke` (owner's own transaction) or `revokeWithSig` (owner-signed `Revoke(mandateId, deadline)`,
  relayed). It stops new holds at once; open holds remain until captured, released or expired, and their exposure
  still falls when they settle.
- Owners and agents sign with EOAs (`ECDSA.tryRecover`); ERC-1271 contract wallets are not supported in v1.

## Known limits

- The allowance the owner grants the vault is shared by all of that owner's mandates. The per-mandate caps limit
  what each agent can hold; the allowance is the outer limit.
- Linter notes left as they are: `arbitrary-send-erc20` on `transferFrom(owner, …)` (the owner is the signer of a
  registered mandate whose agent signed this request; that is the point of the mandate), `reentrancy-events` around
  calls to the vault's own `MandateBook` and the token (both fixed at construction, all state-changing vault entry
  points are `nonReentrant`), `unsafe-typecast` to `uint128` after a cap check against a `uint128` limit.

## How to undo

Nothing is deployed yet. After deployment a change means deploying a new vault (which creates a new book), moving
`config/cagar.json` to the new addresses and noting it in `CHANGELOG.md`; mandates must be registered again on the
new book. Holds in the old vault still settle or expire there.
