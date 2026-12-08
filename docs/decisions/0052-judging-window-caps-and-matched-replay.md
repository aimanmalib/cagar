# 0052 — Caps for the judging window, a replay that matches the task, and a named low-balance error

Date: 2026-12-08 · Status: accepted

## Context

Three things on the live demo misreported what Cagar does to a reviewer who used it more than a couple of times:

- With 3 agent runs per visitor IP per day, the 4th run from one network was a replay of the **last finished run**,
  whatever it was. A reviewer who asked for "a merchant outside the mandate" with the guard off could be shown a guarded
  "Booked" run of a different task. Several reviewers behind one office or event network share one IP, so the cap was
  reached quickly.
- When the demo guest wallet held less tUSD8 than one guest hold, the token's own revert reached the page as a raw
  contract error name.
- The model writes light Markdown, so the transcript showed `**MandateRevoked**` with the asterisks.

## Decision

- **Caps** in `config/cagar.json`: `agent.runsPerIpPerDay` 3 → 20, `agent.mandatesPerIpPerDay` 3 → 20,
  `relayer.demoGuestPerIpPerDay` 5 → 40, `agent.runsPerDay` 40 → 150. The per-IP caps stay in memory and the global
  cap stays in the run store (ADR 0015, 0016).
- **Cost, measured.** Every stored run keeps the token use the Messages API returned (`usage.input_tokens`,
  `usage.output_tokens`). The 8 runs in the live store (2026-11-23 to 2026-12-07, model `claude-haiku-5-5`) used on
  average 7,475 input and 438 output tokens; the largest used 8,526 and 581. At the public price of that model
  ($0.10 per million input tokens and $0.50 per million output tokens, prompts under 100K tokens), one run costs
  $0.00097 on average and $0.00114 at the largest. 150 runs a day at the largest run cost **$0.17 a day**, about
  $1.37 for the eight days to 16 Dec. The relayer's own `dailyTxLimit` (500) still bounds chain traffic.
- **Replay matches the task.** At a cap (or with no model key) the server replays the newest finished run of the
  **same preset** (the console sends the preset name, so a Malay visitor matches an English recording of the same
  preset) or, for the visitor's own words, the same text ignoring case and spacing, **in the same mode** (guard on or
  off). Runs stored before this change carry no preset and match on their text. With no matching run the answer is
  `limit_no_recording` and no run is shown. The transcript of the replayed run carries its own transaction links.
- **`demo_guest_low`.** Before signing a guest hold the relayer reads the demo guest's tUSD8 balance. Below one hold
  (`guestHold.amount`) it refuses with `demo_guest_low` (HTTP 503) before the visitor's per-IP count is used. The
  balance watch (ADR 0044) still warns the operator.
- **Bold in the transcript.** A closed `**…**` pair in the model's text renders as `<strong>`; an unpaired `**` is
  dropped. Text is never parsed as HTML.

## After Demo Day

The caps are sized for judging up to 16 Dec 2026. Lowering them afterwards (for example back to 3 / 3 / 5 / 40) is a
config change and a deploy, recorded here when done.

## How to undo

Set the four values back in `config/cagar.json` and deploy. Reverting the code commit restores "last finished run"
replays and the raw token revert; the stored runs need no change (the `preset` field is optional).
