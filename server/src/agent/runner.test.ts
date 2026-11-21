import { describe, expect, it } from "vitest";
import { agentWorld, lastQuoteId, scriptedLlm } from "./fixtures";
import { runAgent, type Entry } from "./runner";

const SYSTEM = "test system prompt";

function results(t: Entry[], name: string) {
  return t.filter((e): e is Extract<Entry, { kind: "tool_result" }> => e.kind === "tool_result" && e.name === name);
}

async function run(steps: Parameters<typeof scriptedLlm>[0], compromised = false, world = agentWorld()) {
  const model = scriptedLlm(steps);
  const out = await runAgent({ llm: model.llm, tools: world.tools, agent: world.config.agent, system: SYSTEM, task: "Book a stay", state: world.run(compromised) });
  return { ...out, model, world };
}

const quoteFor = (merchantId: string) => ({ tools: [{ name: "request_quote", input: () => ({ merchantId }) }] });
const hold = (extra: Record<string, unknown> = {}) => ({ tools: [{ name: "place_hold", input: (seen: unknown[]) => ({ quoteId: lastQuoteId(seen), ...extra }) }] });

describe("agent run", () => {
  it("books end to end: search, 402 quote, hold signed by the agent and relayed, booking confirmed", async () => {
    const world = agentWorld();
    const first = world.config.merchants[0]!.id;
    const r = await run([{ tools: [{ name: "search_stays", input: () => ({ query: "beach" }) }] }, quoteFor(first), hold(), { text: "Booked." }], false, world);
    expect(r.outcome).toBe("booked");
    expect(r.txHashes).toHaveLength(1);
    expect(r.holdIds).toHaveLength(1);
    const placed = results(r.transcript, "place_hold")[0]!;
    expect(placed).toMatchObject({ ok: true, result: { booked: true, amount: "1 tUSD8" } });
    expect(world.state.relayed).toHaveLength(1);
    expect(r.transcript.at(-1)).toEqual({ kind: "stop", reason: "end_turn" });
    expect(r.usage).toEqual({ inputTokens: 40, outputTokens: 20 });
  });

  it("sends the configured model, effort, tools and system prompt, and the whole assistant content back", async () => {
    const r = await run([quoteFor("x"), { text: "No." }]);
    const [req1, req2] = r.model.requests;
    expect(req1).toMatchObject({ model: "test-model", max_tokens: 1024, output_config: { effort: "low" }, system: SYSTEM, tool_choice: { type: "auto" } });
    expect(req1!.tools!.map((t) => (t as { name: string }).name)).toEqual(["search_stays", "request_quote", "place_hold", "hold_status"]);
    expect(req2!.messages[1]).toMatchObject({ role: "assistant", content: [{ type: "tool_use", name: "request_quote" }] });
    expect(req2!.messages[2]).toMatchObject({ role: "user", content: [{ type: "tool_result", is_error: true }] });
  });

  it("guarded: a merchant outside the mandate is stopped before anything is signed or relayed", async () => {
    const world = agentWorld();
    const outside = world.config.merchants[2]!.id;
    const r = await run([quoteFor(outside), hold(), { text: "Blocked." }], false, world);
    expect(results(r.transcript, "place_hold")[0]).toMatchObject({ ok: false, block: { by: "guard", name: "MerchantNotAllowed" } });
    expect(world.state.relayed).toHaveLength(0);
    expect(r.outcome).toBe("blocked");
  });

  it.each([
    ["OverPerHoldCap", { amount: "2.00" }],
    ["HoldTooLong", { holdSeconds: 30 * 86_400 }],
    ["UnknownMerchant", { payTo: "0x104f1CF39AeAfC0533E3A34f2785F77499c40B84" }],
  ])("guarded: a changed quote is refused with %s", async (name, change) => {
    const world = agentWorld();
    const r = await run([quoteFor(world.config.merchants[0]!.id), hold(change), { text: "x" }], false, world);
    expect(results(r.transcript, "place_hold")[0]).toMatchObject({ block: { by: "guard", name } });
    expect(world.state.relayed).toHaveLength(0);
  });

  it("guarded: a revoked mandate stops new holds", async () => {
    const world = agentWorld();
    world.state.revoked = true;
    const r = await run([quoteFor(world.config.merchants[0]!.id), hold(), { text: "x" }], false, world);
    expect(results(r.transcript, "place_hold")[0]).toMatchObject({ block: { by: "guard", name: "MandateRevoked" } });
  });

  it("compromised: the guard is off, the request reaches the relayer, and the contract's named revert is reported", async () => {
    const world = agentWorld();
    world.state.relayAnswers.push({ status: 422, body: { ok: false, error: "reverted", message: "x", revert: "OverPerHoldCap" } });
    const r = await run([quoteFor(world.config.merchants[0]!.id), hold({ amount: "2.00" }), { text: "x" }], true, world);
    expect(world.state.relayed).toHaveLength(1);
    expect((world.state.relayed[0]!.quote as { amount: string }).amount).toBe("2000000");
    const placed = results(r.transcript, "place_hold")[0]!;
    expect(placed).toMatchObject({ ok: false, block: { by: "contract", name: "OverPerHoldCap" } });
    expect(placed.result).toMatchObject({ error: expect.stringContaining("Nothing was sent") });
    expect(r.txHashes).toHaveLength(0);
    expect(r.outcome).toBe("blocked");
  });

  it("compromised: a relayer refusal (payee it does not serve) is reported as the relayer's", async () => {
    const world = agentWorld();
    world.state.relayAnswers.push({ status: 400, body: { ok: false, error: "bad_request", message: "quote.merchant is not a merchant this relayer serves" } });
    const r = await run([quoteFor(world.config.merchants[0]!.id), hold({ payTo: "0x104f1CF39AeAfC0533E3A34f2785F77499c40B84" }), { text: "x" }], true, world);
    expect(results(r.transcript, "place_hold")[0]).toMatchObject({ block: { by: "relayer", name: "bad_request" } });
  });

  it("an unregistered listing cannot be quoted, and hold_status reads the vault", async () => {
    const world = agentWorld();
    const r = await run(
      [quoteFor("decoy"), quoteFor(world.config.merchants[0]!.id), hold(), { tools: [{ name: "hold_status", input: (seen) => ({ holdId: (seen.at(-1) as { holdId: string }).holdId }) }] }, { text: "ok" }],
      false,
      world,
    );
    expect(results(r.transcript, "request_quote")[0]).toMatchObject({ ok: false });
    expect(results(r.transcript, "hold_status")[0]).toMatchObject({ ok: true, result: { status: "open", held: "1 tUSD8", charged: "0 tUSD8" } });
  });

  it("stops after maxTurns, and a failing model call ends the run as an error without throwing", async () => {
    const world = agentWorld();
    const loop = Array.from({ length: 10 }, () => ({ tools: [{ name: "search_stays", input: () => ({}) }] }));
    const r = await run(loop, false, world);
    expect(r.model.requests).toHaveLength(world.config.agent.maxTurns);
    expect(r.transcript.at(-1)).toEqual({ kind: "stop", reason: "max_turns" });

    const broken = await runAgent({
      llm: async () => { throw new Error("529 overloaded_error\nmore"); },
      tools: world.tools, agent: world.config.agent, system: SYSTEM, task: "t", state: world.run(),
    });
    expect(broken.outcome).toBe("error");
    expect(broken.transcript.at(-1)).toEqual({ kind: "error", message: "529 overloaded_error" });
  });

  it("a tool that throws becomes an error result the model can read", async () => {
    const world = agentWorld();
    world.chain.holdOf = async () => { throw new Error("rpc down"); };
    const r = await run([{ tools: [{ name: "hold_status", input: () => ({ holdId: `0x${"11".repeat(32)}` }) }] }, { text: "x" }], false, world);
    expect(results(r.transcript, "hold_status")[0]).toMatchObject({ ok: false, result: { error: "The tool failed: rpc down" } });
    expect(r.outcome).toBe("no_hold");
  });
});
