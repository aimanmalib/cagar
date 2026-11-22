# 0022 — Failure states in the UI

Date: 2026-11-22 · Status: accepted

## Context

PRD D12 asks for plain-language errors with the contract error name, in the page's language. The relayer, host and
agent refusals already went through `failureText` (`web/src/lib/relay-errors.ts`), but three paths did not:

- The status banner (ADR 0011) only covered an RPC that is down or an indexer that trails the chain. When the app's
  own API could not be reached (the visitor's connection dropped, the server restarting) it kept showing its last
  answer, or nothing.
- "Use my wallet" waited on "Checking the wallet balance…" forever when the balance read failed, and a refused
  network switch was swallowed: the button did nothing visible.
- A helper copied from the starter kit (`web/src/lib/errors.ts`) turned wallet errors into English sentences about
  "orders". Its only caller stored the text in a field no page displayed.

## Decision

- **One pure function decides the banner.** `bannerFor(status, failed, seconds)` in `web/src/lib/banner.ts`, worst
  first: app API unreachable (`banner.serverDown`), RPC down (`banner.rpcDown`), indexer behind
  (`banner.indexerBehind`). When the last poll failed, the stale answer is not shown. The banner clears by itself on
  the next good poll; the interval stays `web.statusPollSeconds` in `config/cagar.json`.
- **The checkout keeps failure codes, not sentences.** WalletPay stores the `ApiFailure` of a failed balance read or
  the code of a failed switch and renders it with `failureText` at render time, so switching language translates an
  error already on screen. A failed balance read offers Try again.
- **Wallet errors are classified in one place.** `walletFailure` walks the error's `cause` / `data` chain and
  returns `user_rejected`, `duplicate_rpc` (MetaMask refuses to add a network whose RPC address another saved network
  already uses) or `generic`. The kit helper and the unused `switchError` field are removed.
- **Tests without a network.** Unit tests for `bannerFor`, `walletFailure` and `failureText` (both languages, never
  the server's English text). The browser spec `e2e/outage.spec.ts` answers `GET /api/status` itself (RPC down,
  indexer behind, request refused, then the real API again), so the shared test chain keeps running; it runs on
  Chromium 1440, WebKit iPhone 13 and Chromium 320 in English and Malay and checks the text, the tone, no sideways
  scroll and no English text on a Malay page.

## Consequences

- One more locale key family to keep in step (`banner.serverDown`, `stay.pay.balanceFailed`, `stay.pay.retry`,
  `stay.pay.switchFailed`, `errors.code.duplicate_rpc`); the locale parity test already enforces both files.
- A single dropped poll shows the server-down banner for one interval. That is honest (the request did fail) and
  clears on its own.

## How to undo

Revert the commit. The banner falls back to RPC and indexer warnings only, and WalletPay to its earlier behaviour;
no data, contract or config changes are involved.
