# 0016 — Agent console

Date: 2026-11-21 · Status: accepted

## Context

PRD D12 asks for an `/agent` console: a mandate card (limits, merchants, validity) with Create and Revoke, a task box
with presets, the tool transcript, and the "Assume the model is compromised" switch. PRD D7 says the console uses the
demo owner and the agent key on the server, so a judge needs no wallet. PRD D6 lists the only calls the relayer pays
for: `authorizeWithReceive`, `permitAndRegister`/`registerMandate`, `authorizeByAgent` and `releaseExpired`. The
backend of ADR 0015 already runs the agent; the browser suite (ADR 0014) must cover the console without calling a model.

## Decision

- **Mandate desk on the server** (`server/src/agent/desk.ts`):
  - `POST /api/agent/mandate` registers a fresh demo mandate (terms from `config.demoMandate`, merchants marked
    `inDemoMandate`, a random salt) signed by the demo owner and relayed as one `permitAndRegister` transaction.
    New config value `agent.mandatesPerIpPerDay` limits creates per visitor IP per day.
  - `GET /api/agent/mandate/<id>` reads the terms, open exposure and revoked flag from `MandateBook`. An unknown id
    (zero owner) is a 404.
  - `POST /api/agent/mandate/<id>/revoke`: the demo owner sends `MandateBook.revoke` from its own key. That keeps the
    relayer to the D6 list instead of adding `revokeWithSig` to it. Only mandates of the demo owner that name this
    server's agent can be revoked here. An empty key answers `owner_out_of_gas`. On Aevum the demo owner needs a
    little tQDAY, like the merchants' capture keys.
- **Console page** (`web/src/app/agent/page.tsx`, `web/src/components/agent/`). The browser keeps the id of the
  mandate it created in `localStorage` and reads the mandate from chain every time. The task presets live in the
  locale files, so each language has its own. Run sends the task, mandate id and switch to `POST /api/agent/run`. The
  transcript shows each tool call and result, and when a hold was stopped, who stopped it (guard, contract simulation
  or relayer) with the plain-language sentence and the contract error name. A replay is labelled "Replay" with its
  reason. The model's own text and the tool results are the agent's English working data and are shown as they are.
- **Scripted model for local chains** (`server/src/agent/scripted.ts`). `CAGAR_AGENT_LLM=scripted` swaps the API
  for a literal-minded stand-in: search, a quote from the listing the task names, a hold carrying any amount the task
  names, then one sentence. It only works when the network's address set is `local`; anywhere else the agent refuses
  to start. `scripts/e2e.sh` turns it on, funds the demo owner, copies the system prompt beside the test config and
  raises the agent caps for the suite. `e2e/agent.spec.ts` (Chromium 1440, WebKit iPhone 13) covers Create, a booked
  hold inside the mandate, the guard stopping a merchant outside it, the contract stopping the same request with the
  switch on, then Revoke and a run stopped as `MandateRevoked`. `/agent` also joins the screen checks in both
  languages.

## Consequences

- Every Create costs one relayer transaction and sets the demo owner's tUSD8 allowance to the vault to the mandate's
  total limit. A permit replaces the allowance; it does not add to it.
- Mandates are per browser. A visitor on another device creates a new one, so the per-IP daily limit is the only
  brake.

## Rollback

Remove `/agent` from the header, delete `web/src/app/agent/` and the three mandate routes. The agent backend (ADR
0015) keeps working through `POST /api/agent/run` with any registered mandate. `git revert` of this change also
removes `agent.mandatesPerIpPerDay` and the scripted model.
