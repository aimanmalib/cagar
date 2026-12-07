# 0050 — Demo film v2: explorer pages, expiry and revoke

Date: 2026-12-07 · Status: accepted

Supersedes in part: 0027 (length of about 80 s and the list of screens; the rest of 0027 stands)

## Context

The first film (0027, 79 s) showed the site's own screens only. A reviewer could not see the chain itself: no block
explorer page, no expiry release by the keeper, and no revoke of an agent mandate, which the relayer can send since
ADR 0043. The source verification inputs (ADR 0046) were also not shown.

## Decision

- **The film is 100 to 120 s** (`filem.json` `tempoh`, now 115 s; `scripts/lib/film.test.ts` checks the range).
- **Explorer pages are captures too.** `tools/video-shots.mjs` adds an `explorer` step that opens the block
  explorer's page of each transaction it just made (the hold, the capture's logs, the revoke) and of the keeper's
  `releaseExpired` given with `--expiry`. The browser frame shows the explorer's own address for these.
- **The host charges two itemized lines in one capture** (`--item late-checkout,extra-cleaning`), so the receipt
  checks more than one line against the `itemsHash` in the `Captured` log.
- **The agent scene revokes.** The run registers a demo mandate when none is active, runs the outside-merchant task
  with the tool guard off (`MerchantNotAllowed`), revokes through the relayer (`revokeWithSig`), then runs a booking
  inside the old limits against the revoked mandate (`MandateRevoked`). `--agent ""` skips the first run, since each
  visitor IP has three agent runs a day.
- **The proof scene shows `scripts/verify-explorer.sh --check` output** (3 of 3 runtime bytecodes match). It does not
  show or claim a "verified" badge on the explorer: verification is submitted only once the repository is public.
- Every transaction and number on screen is recorded in `docs/TEST-RESULTS.md` ("Demo video v2 captures"); the film
  test checks that each explorer link in `filem.json` names a transaction found there.

## Undo

Check out `demo/video/` and `scripts/lib/film.test.ts` from the commit before this one and run the engine's video
build again; the 79 s film's captures and narration come back with them. `tools/video-shots.mjs` keeps working
with `--only home,stay,host,receipt,agent --item late-checkout`.
