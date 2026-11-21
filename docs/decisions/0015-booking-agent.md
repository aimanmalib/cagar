# 0015 — Booking agent backend

Date: 2026-11-21 · Status: accepted

## Context

PRD D9 asks for a booking agent on the Anthropic Messages API with tool use (`claude-haiku-5-5` from the config, the
key from the server env only), four tools (`search_stays`, `request_quote` through the 402 handshake of ADR 0010,
`place_hold`, `hold_status`), listing text treated as data between markers, two layers of defence (a tool guard that
checks the mandate, then the contract), a switch that assumes the model is compromised and turns the guard off, caps
of 40 runs a day and 3 per IP a day with a labelled replay of the last run when a cap is reached, and every run stored
with its transcript and transaction hashes. CI must never call a model.

## Decision

- **Code in `server/src/agent/`**, no framework: `tools.ts` (tool definitions and their server side), `guard.ts`,
  `listings.ts`, `runner.ts` (the loop), `runs.ts` (SQLite store), `service.ts` (checks, caps, replay), `mandate.ts`
  (demo mandate and owner signatures), `chain.ts`, `llm.ts`, `env.ts`. Routes `POST /api/agent/run` and
  `GET /api/agent/runs/<id>` (`server/src/http/agent-routes.ts`, Next routes under `web/src/app/api/agent/`).
- **Official SDK, manual loop.** `@anthropic-ai/sdk` (pinned) behind a one-function `Llm` type, so the tests pass a
  scripted model. The loop sends the configured model, `max_tokens`, `output_config.effort`, the system prompt from
  `config/agent-system.md` and the four tools with `tool_choice: auto`; it appends each response's whole content
  (thinking blocks included), answers every `tool_use` in one user message (`is_error` on refusals), and stops on a
  non-`tool_use` stop reason or after `maxTurns`. A failed model call ends the run as `error`; only the first line of
  the SDK's message is kept.
- **The model never holds a key or a raw signature.** `request_quote` calls the merchant API in process and keeps the
  signed quote under a short `quoteId`. `place_hold` takes that id and optional `amount`, `holdSeconds` and `payTo`
  changes, which is how an injected or compromised model would try to move money; a change voids the merchant's
  quote signature. The server signs the agent's `HoldRequest` with the agent key and the relayer submits it; after the
  receipt the booking is retried with `X-Cagar-Hold`.
- **Tool guard** (skipped when the run sets `compromised: true`): reads the registered mandate, `isRevoked` and
  `openExposure` from chain and checks revocation, expiry, agent, registered payee, merchant list, per-hold cap, hold
  length, total exposure, the quote signer and the quote deadline. Refusals carry the contract error names, so the
  transcript shows one vocabulary. Each place-hold refusal is labelled with who stopped it: `guard`, `contract` (the
  relayer's simulation reverted with a named error; nothing is sent, ADR 0008) or `relayer` (its own allowlist, e.g.
  a payee it does not serve).
- **Untrusted text.** `search_stays` puts each listing's text between `<untrusted-listing-text>` markers after removing
  any marker inside it; the system prompt says the text inside is data. The decoy listing of PRD D8 (`merchantId`
  null, an unregistered `payTo`) lives in `config/cagar.json` with the other listings.
- **Caps and replay.** The run row is written when a run starts, so the global cap (`runsPerDay`, counted per UTC
  day in the store) includes runs in flight and survives a restart. The per-IP cap is in memory; no IP is stored.
  `concurrentRuns` (1) answers `busy` rather than queueing. At a cap, or with no `HACKATHON_ANTHROPIC_KEY`, the answer
  is the last run that finished without an error, with `replay: true` and the reason. A revoked or expired mandate is
  not refused up front: the run shows the guard or the contract stopping it. A mandate naming another agent is refused.
- **Stored runs** (`state/agent/<chainId>.sqlite`, `CAGAR_AGENT_DB` to override): id, start and end, model, task,
  mode, mandate, outcome (`booked`, `held`, `blocked`, `no_hold`, `error`), transcript, transaction hashes, hold ids
  and token use.
- **Tests.** Unit tests with a scripted model, a fake chain and the real merchant API; `server/src/agent-smoke.ts`
  on anvil with the real relayer and contracts (in the gate after the worker smoke).

## Consequences

- E2 (console) needs only the two routes plus a Create/Revoke flow; `mandate.ts` already signs the permit and mandate.
- A model can still waste its turns or book the wrong allowed stay; the caps bound the cost and the mandate bounds the
  money. Both layers are shown in the drill (E3).
- Several app instances would each keep their own per-IP counts and concurrency; the demo runs one.

## How to undo

Remove the two Next routes under `web/src/app/api/agent/` and the agent smoke line in `scripts/gerbang-ujian.sh`;
the agent folder, the `agent` config block and the SDK dependency can then be deleted. Nothing else imports them.
