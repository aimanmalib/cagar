# 0012 — Guest checkout, receipt and read-only chain views

Date: 2026-11-21 · Status: accepted

## Context

PRD D12 asks for `/stay/<listing>` (verified merchant name with a badge, the hold amount and expiry, the sentence
"You can be charged at most X. Anything not captured returns at HH:MM.", a Signed → Submitted → Confirmed timeline
with the transaction link) and `/r/<holdId>` (authorize, every capture with its items and a hash check in the
browser, release or expiry, explorer links). D7 asks for "Use demo guest" and "Use my wallet" with a clear message
at a zero balance. The `Captured` event only stores `itemsHash`; no server keeps the receipt lines.

## Decision

- **Read-only chain views on the server** (`server/src/view/chain-view.ts`), shared by Next and the in-process
  server like the other routes: `GET /api/merchants/<id>` (MerchantRegistry `merchantOf` next to the listing;
  `verified` = registered, active and the on-chain name equals the listed name), `GET /api/holds/<id>/state`
  (`holdOf` with the remaining amount and the listing id), `GET /api/tx/<hash>` (pending / success / reverted) and
  `GET /api/balance/<address>` (tUSD8). The browser never calls the RPC itself, so the public RPC's CORS and limits
  do not matter to the pages. An RPC failure answers 503.
- **Holds are off until the payee check passes**: both buttons stay disabled while the listing is not verified or
  no deployment is configured.
- **Checkout state machine** (`useHoldFlow`): demo guest = one `POST /api/relay/demo-authorize` (the server signs
  and sends); wallet = `signGuestHold` from the SDK in the browser, then `POST /api/relay/authorize`. The page then
  asks `/api/tx/<hash>` every `web.txPollSeconds` until mined and reads the stored expiry for the HH:MM sentence.
  Before that the time is now + hold length, labelled as an estimate.
- **Receipt lines are proven from the published price list.** For each `Captured` event the browser hashes every
  ordered list of distinct `captureItems` (English labels, as `capture` hashed them; at most 6 items = 1,956 lists)
  and compares with the on-chain `itemsHash`. A match shows the lines with "checked in your browser"; no match shows
  the hash alone. No server storage is needed and the check cannot be faked by the server. A host board that
  captures free-form lines (W3 or later) would have to publish them; the page already handles "not on the list".
- **Errors in the page's language**: relayer codes and contract error names map to `errors.*` keys, shown as plain
  text plus the contract error name. The server's English message is not shown.
- New config: `web.txPollSeconds`, `web.receiptPollSeconds`. The public config also carries
  `indexer.confirmations` (the receipt says how long the indexer waits) and honours `CAGAR_DEPLOYMENT` like the API.
- The W2 browser check was `e2e/guest_path.py` (Python Playwright, run by hand on a fork); it is now
  `e2e/guest.spec.ts` in the two-engine suite (ADR 0014).

## Consequences

- Every page load of `/stay/<listing>` costs one registry read, repeated every `web.statusPollSeconds`.
- A capture whose lines are not on the price list has no human-readable lines on the receipt.

## How to undo

Revert the commit. The four GET routes and the two pages go away; the relayer, indexer and booking API are unchanged.
