import { parseEther, parseUnits, type Address } from "viem";
import { describe, expect, it } from "vitest";
import { balanceWatchProblems, lowBalances, lowLine, planGasTopUp, watchConfig, watchList } from "./balance-watch";
import { loadConfig, type CagarConfig } from "./config";

const config = loadConfig();
const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as Address;

describe("balanceWatch config (ADR 0044)", () => {
  it("is valid in config/cagar.json", () => {
    expect(balanceWatchProblems(config)).toEqual([]);
  });

  it("refuses a missing block, a non-decimal amount and a target below its threshold", () => {
    const w = watchConfig(config);
    const without = { ...config, balanceWatch: undefined } as unknown as CagarConfig;
    expect(balanceWatchProblems(without)).toEqual(["balanceWatch is missing"]);
    const bad = { ...config, balanceWatch: { ...w, relayerGasBelow: "lots" } } as unknown as CagarConfig;
    expect(balanceWatchProblems(bad)).toEqual(["balanceWatch.relayerGasBelow must be a decimal string above 0"]);
    const inverted = { ...config, balanceWatch: { ...w, captureGasBelow: "2", captureGasTarget: "1" } } as unknown as CagarConfig;
    expect(balanceWatchProblems(inverted)).toEqual(["balanceWatch.captureGasTarget must not be below captureGasBelow"]);
  });
});

describe("watchList", () => {
  const w = watchConfig(config);
  const list = watchList(config, "aevum");
  const demo = config.merchants.filter((m) => m.demo);

  it("watches the relayer, every demo capture key, the demo guest and the demo owner, with the config thresholds", () => {
    expect(list.map((x) => x.id)).toEqual(["relayer-gas", ...demo.map((m) => `capture-gas-${m.id}`), "guest-token", "owner-token"]);
    expect(list[0]).toMatchObject({ address: config.accounts.relayer.aevum, asset: "gas", below: parseEther(w.relayerGasBelow) });
    demo.forEach((m, i) =>
      expect(list[i + 1]).toMatchObject({ address: m.aevum.captureSigner, asset: "gas", below: parseEther(w.captureGasBelow) }),
    );
    const d = config.token.decimals;
    expect(list.at(-2)).toMatchObject({ address: config.accounts.demoGuest.aevum, asset: "token", below: parseUnits(w.guestTokenBelow, d) });
    expect(list.at(-1)).toMatchObject({ address: config.accounts.demoOwner.aevum, asset: "token", below: parseUnits(w.ownerTokenBelow, d) });
  });

  it("uses the local address set on local chains", () => {
    expect(watchList(config, "local")[0]!.address).toBe(config.accounts.relayer.local);
  });

  it("reports only balances strictly below their threshold, as monitor lines", () => {
    const readings = list.map((x, i) => ({ ...x, balance: i === 0 ? x.below - 1n : x.below }));
    const low = lowBalances(readings);
    expect(low.map((x) => x.id)).toEqual(["relayer-gas"]);
    const line = lowLine(low[0]!, (_asset, v) => v.toString());
    expect(line.split("\t")).toEqual(["low", "relayer-gas", expect.stringContaining(config.accounts.relayer.aevum)]);
    expect(line).toContain("tQDAY");
  });
});

describe("planGasTopUp", () => {
  const keys = [
    { id: "one", address: a(1), balance: 0n },
    { id: "two", address: a(2), balance: 50n },
    { id: "three", address: a(3), balance: 5n },
  ];

  it("tops each key below the threshold up to the target and leaves the others", () => {
    const plan = planGasTopUp(keys, 1_000n, 10n, 20n, 100n, 1n);
    expect(plan).toEqual({ transfers: [{ id: "one", to: a(1), amount: 20n }, { id: "three", to: a(3), amount: 15n }], skipped: [] });
  });

  it("never takes the relayer under its floor, counting the fee, and skips rather than part-pays", () => {
    const plan = planGasTopUp(keys, 125n, 10n, 20n, 100n, 2n);
    expect(plan.transfers.map((t) => t.id)).toEqual(["one"]);
    expect(plan.skipped).toEqual(["three"]);
  });

  it("sends nothing when every key is at or above the threshold", () => {
    expect(planGasTopUp(keys.map((k) => ({ ...k, balance: 10n })), 1_000n, 10n, 20n, 0n, 0n)).toEqual({ transfers: [], skipped: [] });
  });

  it("refuses a target below the threshold", () => {
    expect(() => planGasTopUp(keys, 1_000n, 20n, 10n, 0n, 0n)).toThrow(/below the threshold/);
  });
});
