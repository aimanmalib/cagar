# HTTP API

Every route is served by the same Node process as the web app, under `/api`. The handlers have no framework in them
([`server/src/http/routes.ts`](../server/src/http/routes.ts)), so the Next routes and the in-process server used by the
API cycle run the same code. The TypeScript client in [`packages/cagar-sdk`](../packages/cagar-sdk/) wraps the relayer,
the 402 handshake and the read routes.

Conventions:

- JSON in and out, at most 16,384 bytes per request body, `Cache-Control: no-store` on every answer.
- Amounts and times are decimal strings of base units (tUSD8 has 6 decimals, so `"1000000"` is 1.00 tUSD8) and
  Unix seconds. Addresses, hold ids, mandate ids and signatures are `0x` hex.
- Errors look like `{ "ok": false, "error": "<code>", "message": "<plain English>" }`. When the contract refused a
  call in simulation, `revert` names the error, for example `"OverPerHoldCap"`.
- Limits per IP use `cf-connecting-ip` only when the connecting peer is in a Cloudflare range; otherwise the socket
  address. The numbers are in [`config/cagar.json`](../config/cagar.json) (`relayer`, `merchantApi`, `host`, `agent`).

## Gasless relayer

`POST /api/relay/<action>` sends one contract call and pays its gas. Nothing outside these seven actions is relayed
([`server/src/relayer/requests.ts`](../server/src/relayer/requests.ts), [ADR 0008](decisions/0008-gasless-relayer.md), [ADR 0043](decisions/0043-relay-revoke-with-sig.md)).

| Action | Contract call | Body |
|---|---|---|
| `authorize` | `HoldVault.authorizeWithReceive` | `{ terms: { merchant, merchantRef, payer, amount, expiresAt }, validAfter, validBefore, signature }`; the payer's EIP-3009 `ReceiveWithAuthorization`; build it with `signGuestHold` |
| `demo-authorize` | `HoldVault.authorizeWithReceive` | `{ merchantId }`; the server signs as its demo guest wallet ("Use demo guest") |
| `register-mandate` | `MandateBook.registerMandate` | `{ mandate, ownerSig }` |
| `permit-and-register` | `MandateBook.permitAndRegister` | `{ mandate, ownerSig, permit: { value, deadline, signature } }` |
| `agent-hold` | `HoldVault.authorizeByAgent` | `{ mandateId, quote, quoteSig, requestDeadline, agentSig }`; build it with `signAgentHold` |
| `release-expired` | `HoldVault.releaseExpired` | `{ holdId }` |
| `revoke-with-sig` | `MandateBook.revokeWithSig` | `{ mandateId, deadline, ownerSig }`; the owner's EIP-712 `Revoke`; build it with `signRevoke` |

`mandate` is `{ owner, agent, maxPerHold, maxOpenExposure, maxHoldSeconds, validUntil, merchants: [1..8], salt }` and
`quote` is `{ merchant, merchantRef, amount, holdSeconds, quoteDeadline }`, the JSON forms in
[`packages/cagar-sdk/src/wire.ts`](../packages/cagar-sdk/src/wire.ts).

Before simulation the relayer refuses merchants not in the config, zero amounts, guest holds above `relayer.maxGuestHold`,
holds longer than `relayer.maxHoldSeconds`, and signatures valid for longer than `relayer.maxSignatureSeconds`.

**200** `{ "ok": true, "action": "authorize", "hash": "0x…" }`, plus `holdId` or `mandateId` where there is one. The
same request again returns the first hash with `"replayed": true` and sends nothing.

| Status | `error` | When |
|---|---|---|
| 400 | `bad_request` | A field is missing or malformed, or one of the checks above failed |
| 409 | `in_flight` / `hold_exists` | The same hold or mandate is being sent now, or the hold already exists |
| 422 | `reverted` | The contract refused it in simulation; `revert` names the error. No transaction was sent |
| 429 | `rate_limited` | Per IP, per payer (or mandate), or the demo-guest limit for the day |
| 502 | `unavailable` | The network did not accept the transaction |
| 503 | `relayer_out_of_gas` / `daily_limit` / `demo_off` | The relayer wallet is empty, the daily limit is reached, or this server has no demo guest |

`GET /api/relay/status` → `{ enabled, chainId, relayer, demoGuest, sentToday, dailyTxLimit }`, or `{ enabled: false }`.

## Merchant booking: the x402-style hold handshake

`POST /api/merchants/<merchantId>/book` ([`server/src/merchant/book.ts`](../server/src/merchant/book.ts),
[ADR 0010](decisions/0010-sdk-and-merchant-402-api.md)). The pattern follows HTTP 402 payment flows, but the client
places a refundable hold instead of paying, and the body is Cagar's own. It is not an implementation of the x402
specification.

1. Without a hold: **402** `{ ok: false, error: "hold_required", quote, quoteSig, vault, chainId, merchantId, displayName }`.
   `quote` is signed (EIP-712 `HoldQuote` on the HoldVault domain) by the merchant's registered `quoteSigner` and is
   valid for `merchantApi.quoteSeconds`.
2. Place a hold for that quote: a guest hold through `authorize` with the quote's `merchant` and `merchantRef`, or an
   agent hold through `agent-hold` with the quote and its signature.
3. Retry with the header `X-Cagar-Hold: <holdId>`: **200**
   `{ ok: true, booking: { merchantId, holdId, payer, authorized, expiresAt } }`.

The retry gets a fresh **402** with `error: "hold_not_accepted"` and a `reason` when the hold is unknown
(`unknown_hold`), belongs to another merchant (`other_merchant`), is closed (`closed`), is smaller than the quote
(`too_small`) or has less than `merchantApi.minRemainingSeconds` left (`expiring`). Other answers: 400 malformed
header, 404 unknown merchant, 429 rate limit, 503 the merchant cannot quote.

## Host board (demo merchants)

The demo merchants' capture keys live on the server so that a visitor can play the host
([`server/src/host/desk.ts`](../server/src/host/desk.ts), [ADR 0013](decisions/0013-host-board-and-activity.md)).
A real merchant would call `capture` and `release` from its own key.

| Route | Body | Answer |
|---|---|---|
| `GET /api/host/<merchantId>/holds` | — | `{ ok, merchantId, now, holds: [{ …, remaining, expired }] }` from the indexer |
| `POST /api/host/<merchantId>/capture` | `{ holdId, items: ["late-checkout", …] }` | `{ ok, action, holdId, hash, amount, itemsHash, lines }` |
| `POST /api/host/<merchantId>/release` | `{ holdId }` | `{ ok, action, holdId, hash }` |

Capture lines come only from the published price list (`captureItems` in the config). The amount is their sum and
`itemsHash` is the hash of their English labels and amounts, which the receipt page checks again in the browser
(`itemsHash` and `verifyReceipt` in the SDK). The contract does every money check. Errors as for the relayer, plus 503
`merchant_out_of_gas`.

## Agent console

[`server/src/http/agent-routes.ts`](../server/src/http/agent-routes.ts), [ADR 0015](decisions/0015-booking-agent.md),
[ADR 0016](decisions/0016-agent-console.md).

| Route | Body | Answer |
|---|---|---|
| `POST /api/agent/mandate` | — | Creates a demo mandate from the server's demo owner to its agent, relayed: `{ ok, action, hash, mandateId }` |
| `GET /api/agent/mandate/<mandateId>` | — | `{ ok, mandateId, owner, agent, demo, maxPerHold, maxOpenExposure, openExposure, maxHoldSeconds, validUntil, merchants, revoked }` from chain |
| `POST /api/agent/mandate/<mandateId>/revoke` | — | The demo owner signs a `Revoke` and the relayer submits `revokeWithSig` (ADR 0043): `{ ok, action: "revoke", mandateId, hash }` |
| `POST /api/agent/run` | `{ task, mandateId, compromised? }` | `{ ok, replay: false, run }`: the transcript, every tool call and every transaction hash |
| `GET /api/agent/runs/<runId>` | — | One stored run |

`compromised: true` turns the tool guard off, so whatever the model asks for goes to the relayer and the contract.
Runs are capped per day for everyone (`agent.runsPerDay`) and per IP (`agent.runsPerIpPerDay`); demo mandates per IP by `agent.mandatesPerIpPerDay`. When a cap is reached, another run holds the agent (`reason: "busy"`, `agent.concurrentRuns`), or no model key is
configured, the answer is the last stored run with `replay: true` and a `reason`, labelled "Recorded run" in the console with the date it was recorded.

## Read routes

| Route | Source | Answer |
|---|---|---|
| `GET /api/status` | RPC + indexer | `{ rpc: "up" \| "down", head, indexedBlock, indexer: "ok" \| "behind" \| "off", sources }` (the banner on every page). `sources` = `{ holdVault, mandateBook, merchantRegistry }`, each `true` when the explorer reports verified source, read at most every `web.sourceCheckSeconds`; `null` without an explorer (ADR 0053) |
| `GET /api/activity` | SQLite | `{ counts: { holds, open, captures, releasedOnExpiry, mandates, indexedBlock }, events }` |
| `GET /api/holds/<holdId>` | SQLite | `{ holdId, events }`, oldest first; 404 when nothing is indexed yet |
| `GET /api/holds/<holdId>/state` | chain | `{ holdId, status: "open" \| "closed", payer, merchant, merchantId, authorized, captured, released, … }`, amounts in base units |
| `GET /api/merchants/<merchantId>` | config + chain | `{ id, displayName, demo, address, registered, active, nameOnChain, verified }`; `verified` = registered, active and the on-chain name matches |
| `GET /api/tx/<hash>` | chain | `{ hash, status: "pending" \| "success" \| "reverted", blockNumber }` |
| `GET /api/balance/<address>` | chain | `{ address, balance, decimals }`, the tUSD8 balance |

An RPC failure on a chain read answers 503 `unavailable`, never a stack trace.
