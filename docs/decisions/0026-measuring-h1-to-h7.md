# 0026 — Measuring the PRD results H1 to H7

Date: 2026-11-23 · Status: accepted

## Context

The PRD (§2) pre-registers seven measured results and asks for real numbers in `docs/TEST-RESULTS.md` even when they
miss the target. H1 (contracts), H2 (cycles on Aevum) and H3 (injection drill) were measured while building
(ADR 0005, 0023–0025). Three were not measured yet:

- **H4**: gas of each operation on Aevum. Single transactions were listed per cycle, but no per-function summary.
- **H5**: the judge path: at most 3 clicks to an on-chain receipt without a wallet, one signature and 0 tQDAY with a
  wallet, and the hold visible in the UI within 10 s of authorizing (median of 10 runs).
- **H6**: the keeper releases an expired hold within 2 minutes of expiry (10 samples). One sample existed (51 s).

## Decision

- **H4 from the chain, not from a list we keep.** `scripts/gas-aevum.ts` reads every log HoldVault and MandateBook
  emitted since the deployment block, fetches the transactions, names the function from the calldata and reports
  min / median / max gas per function over successful transactions. Failed transactions emit no logs and are passed
  by hash (cycle (d)); their gas is reported apart. Read-only, no key. Functions never called on Aevum keep their
  local number from the gas report in "H1 — Contracts".
- **H5 and H6 in one live run against the deployed site.** `scripts/measure-live.ts` places `measure.runs` holds
  (`config/cagar.json` → `measure`), one every `spacingSeconds`, each signed once by the demo guest and sent to the
  site's public relayer, which is the "Use my wallet" path with the demo guest as the wallet. It times the request
  until the site's `/api/holds/<id>` (what the receipt page reads) shows the hold (H5), then waits for the site's own
  keeper and takes the release block's time minus the expiry (H6). The holds are small (`amount`) and short
  (`holdSeconds`) so that ten fit in the demo guest's balance and finish in minutes; spacing spreads them over the
  keeper's 60 s cycle, so the samples do not all land on one keeper round. The guest's nonce and tQDAY must not
  change (one signature, no gas) and its tUSD8 must come back in full.
- **Clicks counted in a real browser.** `tools/judge-path.mjs` opens `/` on WebKit iPhone 13 and counts every click
  until the receipt page shows the indexed hold, timing "Use demo guest" → Confirmed and receipt open → indexed row.
- These runs are test transactions under PRD D15: 10 holds and their 10 keeper releases, plus one demo hold.

## Consequences

- The numbers can be re-run by anyone with the demo guest key (H5/H6) or nobody's key (H4); the commands are in
  `docs/TEST-RESULTS.md`.
- The API timing leaves out the page's own poll (`web.receiptPollSeconds`); the browser run includes it.

## How to undo

Delete `scripts/gas-aevum.ts`, `scripts/measure-live.ts`, `scripts/lib/measure.ts` (+ test), `tools/judge-path.mjs`
and the `measure` block of `config/cagar.json`. Nothing else reads them; the on-chain transactions stay.
