import { encodeFunctionData, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { holdVaultAbi, mandateBookAbi } from "@cagar/sdk";
import { loadConfig } from "./config";
import { functionOf, gasByFunction, measureConfig, median, spread, timingVerdict, type TimingRun } from "./measure";

describe("measure helpers (ADR 0026)", () => {
  it("takes the median of odd and even lists without reordering the input", () => {
    const xs = [9, 1, 5];
    expect(median(xs)).toBe(5);
    expect(xs).toEqual([9, 1, 5]);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(() => median([])).toThrow();
    expect(spread([3, 1, 2])).toEqual({ n: 3, min: 1, median: 2, max: 3 });
  });

  it("names the function a transaction called from its input", () => {
    const abis = [
      { contract: "HoldVault", abi: holdVaultAbi },
      { contract: "MandateBook", abi: mandateBookAbi },
    ];
    const id = `0x${"ab".repeat(32)}` as Hex;
    expect(functionOf(abis, encodeFunctionData({ abi: holdVaultAbi, functionName: "releaseExpired", args: [id] }))).toBe(
      "HoldVault.releaseExpired",
    );
    expect(functionOf(abis, encodeFunctionData({ abi: mandateBookAbi, functionName: "revoke", args: [id] }))).toBe("MandateBook.revoke");
    expect(functionOf(abis, "0xdeadbeef")).toBeNull();
  });

  it("summarises gas over successful calls only and counts failed ones apart", () => {
    const rows = [
      { fn: "HoldVault.capture", gasUsed: 98_270, ok: true },
      { fn: "HoldVault.capture", gasUsed: 81_182, ok: true },
      { fn: "HoldVault.capture", gasUsed: 91_581, ok: true },
      { fn: "HoldVault.authorizeByAgent", gasUsed: 76_982, ok: false },
      { fn: "HoldVault.authorizeByAgent", gasUsed: 246_783, ok: true },
      { fn: "MandateBook.revoke", gasUsed: 30_000, ok: false },
    ];
    expect(gasByFunction(rows)).toEqual([
      { fn: "HoldVault.authorizeByAgent", gas: { n: 1, min: 246_783, median: 246_783, max: 246_783 }, failed: 1 },
      { fn: "HoldVault.capture", gas: { n: 3, min: 81_182, median: 91_581, max: 98_270 }, failed: 0 },
    ]);
  });

  it("judges H5 on the median and H6 on the slowest release", () => {
    const run = (visibleMs: number, releaseLateSeconds: number): TimingRun => ({
      holdId: `0x${"00".repeat(32)}`, visibleMs, relayedMs: 1000, releaseLateSeconds,
    });
    const ok = timingVerdict([run(4000, 30), run(12_000, 61), run(6000, 90)], 10_000, 120);
    expect(ok.visible.median).toBe(6000);
    expect(ok.visibleOk).toBe(true);
    expect(ok.releaseOk).toBe(true);
    const slow = timingVerdict([run(11_000, 30), run(12_000, 121), run(6000, 90)], 10_000, 120);
    expect(slow.visibleOk).toBe(false);
    expect(slow.releaseOk).toBe(false);
  });

  it("reads a valid measure block from config/cagar.json and rejects a broken one", () => {
    const config = loadConfig();
    const m = measureConfig(config);
    expect(m.runs).toBeGreaterThan(0);
    expect(config.merchants.map((x) => x.id)).toContain(m.merchant);
    const broken = { ...config, measure: { ...m, baseUrl: "https://x.example/path", runs: 0, merchant: "nobody" } };
    expect(() => measureConfig(broken)).toThrow(/baseUrl[\s\S]*merchant[\s\S]*runs/);
  });
});
