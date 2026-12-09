import { describe, expect, it } from "vitest";
import { loadConfig } from "./config";
import { agentRefusedByContract, smokeConfig, smokeDue, type AgentAnswer } from "./smoke";

const config = loadConfig();
const run = (over: Partial<NonNullable<AgentAnswer["run"]>> = {}): AgentAnswer => ({
  ok: true, replay: false,
  run: {
    id: "r", outcome: "blocked", compromised: true, startedAt: "2026-12-09T00:00:00.000Z",
    transcript: [{ kind: "tool_call" }, { kind: "tool_result", block: { by: "contract", name: "MerchantNotAllowed" }, txHash: "0xab" }], ...over,
  },
});

describe("judge smoke (V3)", () => {
  it("reads smoke from config: a date the run stops on and a console preset", () => {
    const s = smokeConfig(config);
    expect(Number.isNaN(Date.parse(s.until))).toBe(false);
    expect(s.agentPreset).toMatch(/^[a-z]/);
    expect(() => smokeConfig({ ...config, smoke: { until: "soon", agentPreset: "outside" } } as never)).toThrow(/smoke.until/);
  });

  it("does nothing after until", () => {
    const s = { until: "2026-12-15T23:59:00+08:00", agentPreset: "outside" };
    expect(smokeDue(s, new Date("2026-12-15T15:58:00Z"))).toBe(true);
    expect(smokeDue(s, new Date("2026-12-15T16:00:00Z"))).toBe(false);
  });

  it("passes only when the contract refused the compromised agent", () => {
    expect(agentRefusedByContract(run())).toMatchObject({ ok: true, block: "MerchantNotAllowed", txHash: "0xab" });
    expect(agentRefusedByContract({ ...run(), replay: true, reason: "busy" })).toMatchObject({ ok: true, replay: "busy" });
    expect(agentRefusedByContract(run({ outcome: "booked" })).ok).toBe(false);
    expect(agentRefusedByContract(run({ compromised: false })).ok).toBe(false);
    expect(agentRefusedByContract(run({ transcript: [{ kind: "tool_result", block: { by: "guard", name: "MerchantNotAllowed" } }] })).ok).toBe(false);
    expect(agentRefusedByContract({ ok: false, error: "limit_no_recording" })).toMatchObject({ ok: false, why: /limit_no_recording/ });
  });
});
