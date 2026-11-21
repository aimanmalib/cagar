# 0013 — Host board and activity feed

Date: 2026-11-21 · Status: accepted

## Context

PRD D12 asks for `/host` (open holds, an itemized capture form whose total cannot exceed what is left, Release)
and `/activity`. Judges hold no keys, so the demo merchants must be playable from the browser. The receipt page
(ADR 0012) proves capture lines only when they come from the published price list (`captureItems`).

## Decision

- **Capture keys of demo merchants sign on the server.** `server/src/host/desk.ts`, shared by Next and the
  in-process server: `GET /api/host/<merchantId>/holds` (open holds from the indexer, no RPC),
  `POST /api/host/<merchantId>/capture { holdId, items }` and `POST /api/host/<merchantId>/release { holdId }`.
  Only merchants marked `demo` are served; keys come from `<merchant env>_CAPTURE_PRIVATE_KEY` (anvil accounts on
  local chains). A merchant without a key answers 503 and the others keep working.
- **Lines from the price list only.** `items` are `captureItems` ids, distinct; the server builds the lines in
  price-list order with their English labels, sums them and sends `capture(holdId, sum, itemsHash(lines))`. Every
  host capture is therefore provable on `/r/<holdId>`. Free-form lines are not offered.
- **The contract is the only money check.** The server simulates first and returns the contract error by name
  (`HoldExpired`, `ExceedsRemaining`, `HoldClosed`, `NotCaptureKey`) with 422; the page shows it in the page's
  language. The form also refuses a total above what is left, as a convenience.
- **Abuse limits.** `host.perIpPerMinute` per visitor (same IP rule as the relayer), one request per hold at a time
  (409 `in_flight`), one nonce queue per capture key. Anyone can charge a demo hold; that is the point of the demo
  and the amounts are test tokens. A visitor's own-wallet hold to a demo merchant can be charged by anyone too, up
  to what the visitor authorized; the checkout already says the merchant is a demo.
- **Indexer fix.** A capture of everything left closes a hold without a `Released` event. The store now treats a
  hold whose latest `totalCaptured` equals its amount as closed, so the board, the open count and the keeper no
  longer see it as open (before, the keeper would have retried `releaseExpired` on it every round).
- **Activity.** `/activity` reads `GET /api/activity`; events that name a merchant address now carry its listing
  id, so the page shows names while the public config still carries no addresses.
- New config: `host.perIpPerMinute`, `web.hostPollSeconds`. Text: `host.*`, `activity.*`, new `errors.*` keys in
  both locale files.

## Consequences

- On Aevum the capture keys need tQDAY for gas (A1 funds them; the faucet amounts go to the relayer and the demo
  guest). Until then the board answers `merchant_out_of_gas`.
- A new hold appears on the board after `indexer.confirmations` blocks.

## How to undo

Revert the commit. `/host`, `/activity` and the host routes go away; the relayer, indexer, receipt and booking API
are unchanged except that a fully captured hold would count as open again.
