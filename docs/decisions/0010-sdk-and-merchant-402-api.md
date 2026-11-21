# 0010 — `@cagar/sdk`, the merchant 402 booking API and one set of HTTP routes

Date: 2026-11-21 · Status: accepted

## Context

PRD §3.6–3.7 and D10 ask for a TypeScript SDK (typed EIP-3009 / EIP-712 data, a relayer client, a receipt checker)
and a demo merchant API that answers HTTP 402 with a signed hold quote, then confirms the booking when retried with
`X-Cagar-Hold: <holdId>`. Gate G2 asks for cycles (a) and (b) through the API. Until now the ABIs and hashing helpers
lived in `scripts/lib/`, and each Next route parsed its own request.

## Decision

- **`packages/cagar-sdk` (`@cagar/sdk`) owns the client side.** Contract ABIs with every named error, typed data
  (tUSD8 `ReceiveWithAuthorization` and `Permit`, `HoldQuote`, `HoldRequest`, `Mandate`), `holdIdOf`,
  `authorizationNonce`, `quoteHashOf`, signing helpers (`signGuestHold`, `signQuote`, `recoverQuoteSigner`,
  `signAgentHold`, `signMandate`), JSON wire forms (bigints as decimal strings), `itemsHash` + `verifyReceipt`, and
  `createCagarClient` for `/api/relay/*`, `/api/merchants/<id>/book`, `/api/activity` and `/api/holds/<holdId>`.
  `scripts/lib/holds.ts` re-exports from it; the relayer and the scripts sign with the same code a wallet app would.
  It depends on viem only and is not published to npm (PRD §3 non-goal).
- **Stateless 402 handshake.** `POST /api/merchants/<id>/book` without the header → `402` with
  `{quote, quoteSig, vault, chainId, merchantId, displayName}`: a fresh random `merchantRef`, `guestHold.amount` over
  `guestHold.holdSeconds`, a deadline `merchantApi.quoteSeconds` ahead, signed by the merchant's `quoteSigner`
  (`<MERCHANT_n>_QUOTE_SIGNER_PRIVATE_KEY`). With the header, the server reads the hold from the vault and books it
  when it is open, belongs to this merchant (the hold id commits to the merchant), covers the quoted amount and has
  at least `merchantApi.minRemainingSeconds` left. Otherwise it answers a fresh `402` with `reason`
  (`unknown_hold`, `other_merchant`, `closed`, `too_small`, `expiring`). No quote list is kept, so a restart loses
  nothing; the booking id is the hold id. The same quote serves a guest hold (EIP-3009, terms from the quote) and an
  agent hold (`authorizeByAgent`). README calls this an "x402-style hold handshake", not x402 compliance.
- **One set of routes.** `server/src/http/routes.ts` turns a standard `Request` into a `Response` for every API
  route; the Next route files only name the path. `server/src/http/serve.ts` serves the same routes over `node:http`
  on 127.0.0.1, and `server/src/local-api.ts` runs relayer, merchant API, indexer and keeper in one process for
  `scripts/cycle-api.ts`, so the gate exercises the HTTP layer without building the web app.
- **New route `GET /api/holds/<holdId>`**: the indexed events of one hold (for the receipt page, and for the cycle to
  check receipts against what the indexer saw).

## Consequences

- `scripts/cycle-api.ts a b` checks on every run that the SDK's `quoteHashOf`, `holdIdOf` and `authorizationNonce`
  equal the deployed contract's, that the quote is signed by the configured `quoteSigner`, that each receipt matches
  its `Captured` event, and that the booking route refuses the hold once closed. The gate runs it on anvil; it also
  runs against the Aevum fork and, with `--app <url>`, against a running web app.
- Quote signing is rate-limited per visitor IP (`merchantApi.perIpPerMinute`, same IP rules as the relayer).
- A booking is only as strong as the on-chain check: two bookings for one hold get the same booking id, which the
  demo accepts (one hold = one stay).

## How to undo

Delete `web/src/app/api/merchants/` and `web/src/app/api/holds/`, `server/src/merchant/`, the `merchantApi` config
block and the gate's `cycle-api` step. The SDK can stay on its own; to drop it, move `abi.ts`, `mandate-abi.ts`,
`typed-data.ts` and `receipt.ts` back under `scripts/lib/` and point the imports there.
