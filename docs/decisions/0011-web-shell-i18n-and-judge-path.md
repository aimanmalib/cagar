# 0011 — Web shell, EN/BM text files and the judge path

Date: 2026-11-21 · Status: accepted

## Context

PRD D12 asks for a web app in English (default) and Malay with a judge path on `/` (three buttons and live counts
from the indexer), a `/docs` page and plain-language errors; H7 asks for no horizontal overflow at Chromium 1440 px
and WebKit iPhone 13, with both languages complete. The app still carried the starter kit's Setup, Checkout,
Receipts and Activity pages, its own relayer route and the kit's brand colors.

## Decision

- **Text lives in `locales/en.json` and `locales/ms.json`** with the same nested keys. Code names keys only
  (`t("home.steps.guest.title")`, typed from `en.json`, so a wrong key fails `tsc`). `{name}` placeholders are filled
  at render. A unit test (`web/src/lib/i18n.test.ts`) fails on a missing key, an empty text, a placeholder that
  differs between the two files, or Malay text left equal to the English one (names and contract names excepted).
- **Language choice = the `cagar-lang` cookie.** The root layout reads it on the server, so the first render and
  `<html lang>` are already in the chosen language; the EN/BM toggle updates the page at once and writes the cookie.
  The wallet dialog follows (`en-US` / `ms-MY`).
- **The pages read the public part of `config/cagar.json`** from the layout (`publicConfigFromEnv` in
  `@cagar/server`): token, merchant ids and names, demo amounts and durations, capture items, demo mandate limits,
  the new `web` block, and the network with contract addresses when deployed. It never carries key names or
  merchant signer addresses. New `web` block: `judgeListing`, `repoUrl`, `statusPollSeconds`, `rpcTimeoutMs`,
  `indexerLagBlocks`, `activityPollSeconds`; `validateConfig` checks it.
- **`GET /api/status` + banner.** The server asks the configured RPC for `eth_blockNumber` (timeout
  `web.rpcTimeoutMs`) and compares it with the indexer's cursor. The banner under the header shows when the RPC is
  down or the indexer trails by more than `web.indexerLagBlocks`, and stays hidden otherwise. One answer is shared
  for half the poll interval, so open tabs do not multiply calls to the public RPC.
- **Judge path on `/`:** a to-scale drawing of one demo hold (held amount, the configured capture items, what
  returns), a guide note that is open on the first visit and remembers being hidden, three ordered steps
  (`/stay/<judgeListing>`, `/host`, `/agent`) and the live counts from `/api/activity`. The step screens ship in
  W2, W3 and E2; until then their links reach a translated not-found page.
- **Removed starter-kit pages:** `/checkout`, `/receipts/<id>`, the kit's `/activity` (read the kit's Checkout
  contract) and its `/api/relay` route. `/activity` comes back on the indexer in W3.
- **Look:** a light theme with three money colors used for one meaning each: held (indigo), charged (amber),
  returned (teal). Schibsted Grotesk for text, IBM Plex Mono for hashes and code only. One load animation (the
  charged segments filling the hold), off under `prefers-reduced-motion`; no blur or backdrop filters.

## Consequences

- Every new screen adds keys to both locale files; the unit test keeps them in step.
- The layout reads cookies, so every page renders on request (it already did: the API and indexer are dynamic).

## How to undo

Revert the commit. The kit pages come back from history; the locale files and the `web` config block can stay
unused without effect.
