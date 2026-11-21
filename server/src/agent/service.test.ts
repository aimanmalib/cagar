import { describe, expect, it } from "vitest";
import { agentAccount, agentWorld, fixtureMandate, MANDATE_ID, NOW, scriptedLlm } from "./fixtures";
import { openRunStore } from "./runs";
import { createAgentService } from "./service";
import type { Llm } from "./runner";

const ctx = (ip = "198.51.100.20") => ({ headers: new Headers({ "x-forwarded-for": ip }) });
const body = (over: Record<string, unknown> = {}) => ({ task: "Book a stay by the beach", mandateId: MANDATE_ID, ...over });

function setup(o: { llm?: Llm | null; clock?: { t: number } } = {}) {
  const world = agentWorld();
  const store = openRunStore(":memory:");
  const clock = o.clock ?? { t: NOW * 1000 };
  let n = 0;
  const service = createAgentService({
    config: world.config,
    store,
    llm: o.llm === null ? undefined : (o.llm ?? scriptedLlm([{ text: "Nothing to book." }]).llm),
    system: "s",
    agentAddress: agentAccount.address,
    mandateOf: async (id) => {
      if (id !== MANDATE_ID) throw new Error("UnknownMandate");
      return fixtureMandate(world.config);
    },
    toolsFor: () => world.tools,
    now: () => clock.t,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
  return { service, store, world, clock };
}

describe("agent service", () => {
  it("refuses bad bodies and mandates that are unknown or name another agent", async () => {
    const { service } = setup();
    expect((await service.run({ mandateId: MANDATE_ID }, ctx())).status).toBe(400);
    expect((await service.run(body({ task: "x".repeat(201) }), ctx())).body.error).toBe("bad_request");
    expect((await service.run(body({ compromised: "yes" }), ctx())).status).toBe(400);
    expect((await service.run(body({ mandateId: `0x${"cd".repeat(32)}` }), ctx())).body.error).toBe("unknown_mandate");

    const other = setup();
    const svc = createAgentService({
      config: other.world.config, store: other.store, llm: scriptedLlm([]).llm, system: "s",
      agentAddress: "0x0000000000000000000000000000000000000001", mandateOf: async () => fixtureMandate(other.world.config), toolsFor: () => other.world.tools,
    });
    expect((await svc.run(body(), ctx())).body.error).toBe("other_agent");
  });

  it("stores every run with its task, mode and transcript, and serves it by id", async () => {
    const { service, store } = setup();
    const res = await service.run(body({ compromised: true }), ctx());
    expect(res.status).toBe(200);
    const run = res.body.run as { id: string; outcome: string; compromised: boolean; finishedAt: string; transcript: unknown[] };
    expect(res.body.replay).toBe(false);
    expect(run).toMatchObject({ outcome: "no_hold", compromised: true, model: "test-model", task: "Book a stay by the beach" });
    expect(run.finishedAt).toBeTruthy();
    expect(service.get(run.id)).toEqual(run);
    expect(store.countDay(new Date(NOW * 1000).toISOString().slice(0, 10))).toBe(1);
  });

  it("per IP: after the cap the visitor gets the last finished run, labelled as a replay", async () => {
    const { service } = setup();
    const a = await service.run(body(), ctx("198.51.100.1"));
    await service.run(body(), ctx("198.51.100.1"));
    const third = await service.run(body(), ctx("198.51.100.1"));
    expect(third.body).toMatchObject({ ok: true, replay: true, reason: "ip_limit" });
    expect((third.body.run as { id: string }).id).not.toBe((a.body.run as { id: string }).id);
    expect((await service.run(body(), ctx("198.51.100.2"))).body.replay).toBe(false);
  });

  it("global: the daily cap counts stored runs (it survives a restart) and resets on the next UTC day", async () => {
    const first = setup();
    for (const ip of ["203.0.113.1", "203.0.113.2", "203.0.113.3"]) expect((await first.service.run(body(), ctx(ip))).body.replay).toBe(false);
    // A new service on the same store = a restarted server.
    const restarted = createAgentService({
      config: first.world.config, store: first.store, llm: scriptedLlm([]).llm, system: "s", agentAddress: agentAccount.address,
      mandateOf: async () => fixtureMandate(first.world.config), toolsFor: () => first.world.tools, now: () => first.clock.t,
    });
    expect((await restarted.run(body(), ctx("203.0.113.9"))).body).toMatchObject({ replay: true, reason: "daily_limit" });
    first.clock.t += 86_400_000;
    expect((await restarted.run(body(), ctx("203.0.113.9"))).body.replay).toBe(false);
  });

  it("without a model key every run is a replay; with nothing stored yet the answer is 429", async () => {
    const { service, store } = setup({ llm: null });
    expect((await service.run(body(), ctx())).status).toBe(429);
    store.save({
      id: "stored", startedAt: "2026-11-01T00:00:00.000Z", finishedAt: "2026-11-01T00:01:00.000Z", model: "m", task: "t", compromised: false,
      mandateId: MANDATE_ID, outcome: "booked", transcript: [], txHashes: [], holdIds: [], usage: { inputTokens: 1, outputTokens: 1 },
    });
    expect((await service.run(body(), ctx())).body).toMatchObject({ replay: true, reason: "no_model", run: { id: "stored" } });
  });

  it("a run that errors is stored as an error and never replayed; one run at a time", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: Llm = async () => {
      await gate;
      throw new Error("500 api_error");
    };
    const { service, store } = setup({ llm: slow });
    const pending = service.run(body(), ctx("203.0.113.5"));
    await new Promise((r) => setTimeout(r, 0));
    expect((await service.run(body(), ctx("203.0.113.6"))).body.error).toBe("busy");
    release();
    expect(((await pending).body.run as { outcome: string }).outcome).toBe("error");
    expect(store.lastReplayable()).toBeUndefined();
  });
});
