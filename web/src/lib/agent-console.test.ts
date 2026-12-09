import { describe, expect, it } from "vitest";
import { recordedOn, runPlan } from "./agent-console";

describe("agent console run plan (V3)", () => {
  it("creates the demo mandate and runs in one click from an empty browser", () => {
    expect(runPlan({ deployed: true, savedId: null, hasView: false })).toBe("create-then-run");
  });
  it("runs under the mandate it has, and waits while a saved one is read back", () => {
    expect(runPlan({ deployed: true, savedId: "0xab", hasView: true })).toBe("run");
    expect(runPlan({ deployed: true, savedId: "0xab", hasView: false })).toBe("wait");
  });
  it("is off with no contracts on this network", () => {
    expect(runPlan({ deployed: false, savedId: null, hasView: false })).toBe("off");
  });
  it("dates a recorded run in UTC, in either language", () => {
    expect(recordedOn("2026-12-08T22:40:00.000Z", "en")).toMatch(/8 Dec 2026.*22:40.*UTC/);
    expect(recordedOn("2026-12-08T22:40:00.000Z", "ms")).toMatch(/2026/);
    expect(recordedOn("not a date", "en")).toBe("not a date");
  });
});
