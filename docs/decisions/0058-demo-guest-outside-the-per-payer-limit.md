# 0058 — Demo guest holds are not counted against the per-payer limit; the demo hold is 0.50 tUSD8

Date: 2026-12-09 · Status: accepted

## Context

The relayer limits each payer to `relayer.perPayerPerMinute` requests a minute (ADR 0008), so one wallet cannot
flood it. "Use demo guest" signs every visitor's hold with the same server wallet, the demo guest, so that window
counted all visitors together: on 9 Dec 2026, four WebKit iPhone 13 visitors pressing "Use demo guest" on the live
site within the same seconds got three confirmed holds and one HTTP 429 `rate_limited` ("Too many requests from this
network"), although each came from its own browser and the demo guest could cover all four.

The demo hold was 1.00 tUSD8 while the demo guest holds about 2.15 tUSD8 between refills, so two visitors could hold
at once and a third met `demo_guest_low`.

## Decision

- `demo-authorize` skips the per-payer window. Demo holds stay limited per visitor IP (`perIpPerMinute`,
  `demoGuestPerIpPerDay`), by `dailyTxLimit` and by the demo guest's balance (ADR 0052, 0054). Every other action
  keeps the per-payer limit.
- `guestHold.amount` 1.00 → 0.50. The two demo charges (0.15 + 0.20) still fit and 0.15 goes back; `holdSeconds`
  stays 600 so a slow visitor can still charge as the host.
- When the demo guest cannot cover a hold, the checkout links to the agent console and to the film
  (`web.videoUrl`) under the sentence that names when the next hold is free.

## Consequences

The demo guest can hold as many deposits at once as its balance covers (balance ÷ 0.50). A visitor who opens many
IPs could spend the demo balance faster; the balance watch (ADR 0044) and the recycle cron (ADR 0054) already cover
that, and the holds return on their own after 10 minutes.

## How to undo

Remove the `action !== "demo-authorize"` condition in `server/src/relayer/relayer.ts` and set
`guestHold.amount` back to "1.00" in `config/cagar.json`; deploy.
