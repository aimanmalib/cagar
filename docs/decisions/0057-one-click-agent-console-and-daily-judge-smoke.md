# 0057 — One click from an empty agent console, a recorded run while the agent is busy, and a daily judge-path smoke test

Date: 2026-12-09 · Status: accepted

## Context

A judge who opens `/agent` in a fresh browser has no mandate. Run was disabled with "Create a mandate first.", so step
3 of "Judges in 2 minutes" needed two actions in a set order (Create mandate, wait for its block, then Run), and a
judge who pressed Run first got nothing.

The agent runs one task at a time (`agent.concurrentRuns`). A second visitor during a run got HTTP 429 `busy` and an
error line in the transcript, although the run store usually holds a finished run of the same task in the same mode,
which the console already shows when a daily or per-IP cap is reached (ADR 0052).

Nothing checked the whole judges' path on the live site between deploys. The uptime monitor (ADR 0024) reads
`/api/status` and the balance watch (ADR 0044) reads balances; neither places a hold, charges it or runs the agent.

## Decision

- **One click.** `runPlan` (`web/src/lib/agent-console.ts`) decides what Run does: with no mandate saved in this
  browser it is "Create demo mandate and run": the console sends the existing create call (`POST /api/agent/mandate`,
  terms from `demoMandate`), waits for its block, then runs the task under the new mandate. While a saved mandate is
  being read back the button waits, so a reload never creates a second mandate. The Create mandate button on the
  mandate card stays.
- **Busy = recorded run.** `server/src/agent/service.ts` answers a busy agent like a cap: the newest finished run of the
  same task in the same mode, `replay: true, reason: "busy"`. With no such run the answer stays HTTP 429 `busy`. The
  console labels every replay "Recorded run" (was "Replay") and gives the date it was recorded; its steps keep their
  transaction links.
- **Smoke test.** `scripts/judge-smoke.ts` walks the judges' path against the live site through the same HTTP calls
  the pages make: the merchant's 402 quote and a demo-guest hold through the relayer, two itemized captures and a
  release (`cycleA`, reusing `scripts/lib/api-cycles.ts`), both receipts checked against the `itemsHash` of their
  `Captured` events, `/r/<hold>` answering 200, then a new demo mandate and the agent with the guard off asked for
  `smoke.agentPreset` (a merchant outside the mandate), which the contract must refuse. A recorded run passes too and
  the result says so. `deploy/smoke-cron.sh` runs it from the host's cron once a day (the guest's and the capture key
  stay on the host, ADR 0024), with Node 22 from `NODE_DIR`, `flock`, and a warning through `CAGAR_NOTIFY_CMD` (or
  `NOTIFY_CMD`) on each failed run and one note on the first pass after. After `smoke.until` (the end of judging) the
  wrapper exits 0 before starting node.

## Consequences

- Step 3 of the judges' path works from an empty browser in one click.
- A busy agent no longer shows an error when a recording of the same task exists.
- Each smoke run sends one hold, three merchant transactions, one mandate and one agent run on Aevum testnet: once a
  day, from 9 to 15 December, and nothing after (PRD D15). It counts against the host IP's guest-hold, mandate and run
  caps like any visitor.

## Undo

- Console: revert the commit; Run goes back to needing a mandate first.
- Busy answer: in `service.ts` return `refuse(429, "busy", …)` again when `running >= concurrentRuns`.
- Smoke test: remove the `smoke-cron.sh` line from the host's crontab, or set `smoke.until` to a past date.
