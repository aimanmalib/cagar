# 0018 — MCP server for agent holds

Date: 2026-11-21 · Status: accepted

## Context

PRD §3.9 (S1) adds a small MCP server that wraps the SDK with three tools, `place_hold`, `hold_status` and
`mandate_info`, on the condition that the injection drill (G4, ADR 0017) passed before 2026-12-03. It did, on
2026-11-21. The point is reuse: any MCP client (a desktop assistant, an IDE agent, another team's agent) can hold a
deposit under an owner's mandate without our agent console, while the limits stay where they are enforced today, in
`MandateBook` and `HoldVault`.

## Decision

- **New workspace package `packages/cagar-mcp` (`@cagar/mcp`)**, stdio transport, built on the official
  `@modelcontextprotocol/sdk` (1.32.2, exact) with `zod` (4.6.7, already in the lockfile) for input schemas. A
  hand-written JSON-RPC loop would be smaller, but the official server gets the protocol version negotiation,
  capability handshake and schema publishing right, and the tests drive it with the official client.
- **The agent key lives in the MCP process** (`CAGAR_AGENT_KEY`); the model sees only tool results. Everything else
  comes from the environment too: the Cagar server URL (relayer + merchant 402 API), the RPC URL, the vault and
  mandate book addresses, and an optional default mandate. Two tunables, `requestSeconds` and
  `receiptTimeoutSeconds`, are in `config/cagar.json` → `mcp`. The chain id is read from the RPC.
- **No tool takes an amount, a payee or a duration.** `place_hold` takes a merchant id (and optionally a mandate id),
  asks the merchant for its signed quote (402), and signs the agent's `HoldRequest` for that quote unchanged. A prompt
  injection can at most pick a different merchant or mandate; the contract then refuses with its named error
  (`MerchantNotAllowed`, `OverPerHoldCap`, `OverExposureCap`, …) in the relayer's simulation, and nothing is sent.
- **One check before signing:** the quote must name the configured vault and chain (`wrong_vault` otherwise), so a
  merchant cannot point the agent at a contract the operator did not choose.
- **No copy of the console's tool guard.** The guard in `server/src/agent/guard.ts` exists to stop a model that edits
  quotes; here the model cannot edit them, and the relayer simulates every call, so a refused hold costs nothing. The
  contract is the authority; the tool reports its error name.
- **The request deadline follows chain time** (latest block + `requestSeconds`), the clock the contract checks.
- **Results** are JSON (text content for any client, the same object as structured content), with `isError` on
  refusals. They carry addresses, amounts, hold ids and tx hashes; never the key or the agent's signature.
- **Tests:** unit tests with a fake chain and API and real signatures (`tools.test.ts`); protocol tests with the
  official client over an in-memory transport and the real binary over stdio (`server.test.ts`); and
  `server/src/mcp-smoke.ts`, run by every gate on anvil after the agent smoke: real relayer and 402 API on 127.0.0.1,
  real contracts, the binary spawned over stdio.

## Consequences

- The MCP server is a second client of the same relayer, so the relayer's per-IP, per-payer and daily limits apply
  to it unchanged.
- It is not published to npm (PRD §3, not in scope); users run it from a clone with `pnpm --filter @cagar/mcp start`.
- An operator who points it at a mandate whose agent is another address gets `AgentMismatch` from the contract;
  `mandate_info` shows `agentIsThisServer` so the mismatch is visible before a hold is tried.

## How to undo

Delete `packages/cagar-mcp`, `server/src/mcp-smoke.ts`, its gate step in `scripts/gerbang-ujian.sh`, the `mcp-smoke`
script and the `@modelcontextprotocol/sdk` dev dependency in `server/package.json`, and the `mcp` block in
`config/cagar.json`, then `pnpm install`. Nothing else imports the package.
