# 0054 — Demo guest: the real retry time, no "another hold" it cannot cover, and an earlier balance warning

Date: 2026-12-08 · Status: accepted

Supersedes: ADR 0044, only where `balanceWatch.guestTokenBelow` is one guest hold and `ownerTokenBelow` one agent hold.

## Context

When the demo guest wallet held less than one guest hold, "Use demo guest" answered `demo_guest_low` with "Try again
in a few hours" (ADR 0052). That was a guess. Guest holds last `guestHold.holdSeconds` (600 s), and the keeper releases
an expired hold within `keeper.intervalSeconds`, so the wallet is usually free again within minutes, and the indexer
already knows when. The checkout also offered "Place another hold" after a hold that had just used the last of the
wallet, so the next click was certain to fail. `deploy/monitor.sh` warned only when the wallet could not cover even one
hold, which is when visitors already see the failure.

## Decision

- **Real retry time.** `server/src/relayer/demo-free.ts` walks the demo guest's open holds (payer = demo guest, no
  mandate) from the indexer by expiry, adding each hold's uncaptured rest to the balance. The first expiry at which the
  total reaches one guest hold, plus one keeper round, is `retryAt`. An expiry already past counts from now. No such
  hold = `retryAt: null`: the wallet has to be refilled and no time is promised.
- `demo_guest_low` carries `retryAt` (ISO) and `retrySeconds`. The page says "All demo deposits are in use. The next one
  is free at {time} (in {minutes} min), or use your own wallet.", or the refill sentence when `retryAt` is null.
- **No impossible second hold.** `GET /api/relay/status` (existing) gains `demo: { ready, retryAt, retrySeconds }`
  from the same check. After a hold is confirmed the checkout reads it once and, when `ready` is false, replaces "Place
  another hold" with the sentence above. An unreadable answer keeps the link (the relayer still refuses by name).
- **Earlier warning.** `balanceWatch.guestTokenBelow` = 3 × `guestHold.amount` (3.00) and `ownerTokenBelow` =
  3 × `demoMandate.maxPerHold` (4.50): the monitor warns while three holds are still possible. The values stay in
  `config/cagar.json`; the scripts hold none. The host's monitor cron is unchanged and has no end date.

## Consequences

- A failed indexer read (locked database) is logged and treated as no open holds: the refill sentence, never a wrong time.
- Holds released early by the merchant come back sooner than `retryAt`; the time shown is the latest it will take.
- At today's balances the guest and owner warnings fire once, which is the point: funding follows (plan line V7).

## How to undo

Revert the commit. `retryAt` and `demo` are additive fields; older pages ignore them. Setting `guestTokenBelow` and
`ownerTokenBelow` back to `1.00` and `1.50` restores the ADR 0044 thresholds without code changes.
