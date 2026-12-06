# 0043 — The relayer submits the owner's signed revoke (`revokeWithSig`)

Date: 2026-12-06 · Status: accepted

Amends: ADR 0008 and ADR 0016 (the relayer allowlist of PRD D6 grows by one call; nothing else in D6 changes).

## Context

The agent console's Revoke button sent `MandateBook.revoke` from the demo owner's own key (ADR 0016), because the
relayer allowlist (PRD D6, ADR 0008) had five calls and `revoke` was not one of them. On the live demo the demo
owner's key held 0 tQDAY, so every Revoke answered HTTP 503 `owner_out_of_gas`. The one action that shows the owner
is in control was the one a judge could not complete. The contract already has the gasless path:
`revokeWithSig(mandateId, deadline, ownerSig)` accepts an EIP-712 `Revoke(bytes32 mandateId,uint256 deadline)`
signed by the mandate's owner and may be submitted by anyone.

## Decision

- The relayer allowlist gains a sixth call, `revoke-with-sig` → `MandateBook.revokeWithSig`. The body is
  `{ mandateId, deadline, ownerSig }`; the deadline must lie inside the same signature window as every other signed
  request (`relayer.maxSignatureSeconds`). The contract checks the signature against the mandate's owner, so the
  relayer cannot revoke a mandate nobody signed for, and a revoke only ever reduces what an agent can do.
- Requests are keyed `revoke:<mandateId>` for idempotency and rate-limited per mandate like other calls.
- The console's mandate desk signs the `Revoke` with the demo owner's key and hands it to the relayer. The demo
  owner's key no longer needs gas for anything.
- The SDK gains `revokeTypes`, `signRevoke` and `client.revokeWithSig`, so any owner can revoke from a wallet
  without gas.
- No contract changes; the deployed MandateBook already has `revokeWithSig`.

## Checks

- `server/src/agent/desk.test.ts`: Revoke sends exactly one `revokeWithSig` from the relayer, the call encodes with
  selector `revokeWithSig(bytes32,uint256,bytes)`, and the signature recovers to the demo owner; an empty relayer
  answers `relayer_out_of_gas`. Against the previous desk these fail.
- `server/src/relayer/requests.test.ts`: the allowlist is exactly the six functions; a passed or far deadline and a
  short signature are refused.

## Undo

Revert the commit. The desk then sends `revoke` from the demo owner's key again, which needs that key funded with
tQDAY; the relayer goes back to five calls.
