import { describe, expect, it } from "vitest";
import { ContractFunctionRevertedError, encodeErrorResult, parseUnits, type Hex } from "viem";
import { holdVaultAbi, itemsHash } from "@cagar/sdk";
import type { OpenHold } from "../indexer/store";
import type { RelayChain } from "../relayer/chain";
import { DEPLOYMENT, fakeChain, fixtureConfig } from "../relayer/fixtures";
import { createHostDesk } from "./desk";

// Frozen test values: the price list and limits here never follow what the owner sets in config/cagar.json.
const ITEMS = [
  { id: "a", amount: "0.15", label: { en: "Line A", ms: "Baris A" } },
  { id: "b", amount: "0.20", label: { en: "Line B", ms: "Baris B" } },
  { id: "c", amount: "0.10", label: { en: "Line C", ms: "Baris C" } },
];
const HOLD = `0x${"ab".repeat(32)}` as Hex;
const NOW = 1_800_000_000_000;
const ctx = (ip = "198.51.100.7") => ({ headers: new Headers({ "x-forwarded-for": ip }) });

function setup(o: { chains?: Map<string, RelayChain>; holds?: OpenHold[] } = {}) {
  const config = fixtureConfig();
  config.captureItems = structuredClone(ITEMS);
  config.host = { perIpPerMinute: 3 };
  config.merchants = config.merchants.map((m, i) => ({ ...m, demo: i < 2 }));
  const [first, second] = config.merchants;
  const fake = fakeChain();
  const chains = o.chains ?? new Map([[first!.id, fake.chain]]);
  const desk = createHostDesk({
    config, addressSet: "local", deployment: DEPLOYMENT, chains, openHolds: () => o.holds ?? [],
    now: () => NOW, sleep: async () => {}, log: () => {},
  });
  return { desk, fake, config, first: first!, second: second!, third: config.merchants[2]! };
}

const open = (holdId: Hex, merchant: string, expiresAt: number, captured = "0"): OpenHold => ({
  holdId, payer: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", merchant: merchant as `0x${string}`, amount: "1000000", captured, expiresAt, mandateId: null,
});

describe("host desk", () => {
  it("lists only this merchant's open holds with what is left and whether they expired", () => {
    const { config } = setup();
    const [m1, m2] = config.merchants;
    const nowS = NOW / 1000;
    const { desk } = setup({
      holds: [open(HOLD, m1!.local.merchant.toLowerCase(), nowS + 60, "150000"), open(`0x${"cd".repeat(32)}`, m2!.local.merchant, nowS + 60), open(`0x${"ef".repeat(32)}`, m1!.local.merchant, nowS)],
    });
    const res = desk.holds(m1!.id);
    expect(res.status).toBe(200);
    const holds = res.body.holds as { holdId: string; remaining: string; expired: boolean }[];
    expect(holds.map((h) => [h.holdId, h.remaining, h.expired])).toEqual([
      [HOLD, "850000", false],
      [`0x${"ef".repeat(32)}`, "1000000", true],
    ]);
  });

  it("captures the picked price-list lines in list order, hashed with their English labels", async () => {
    const { desk, fake, first } = setup();
    const res = await desk.act(first.id, "capture", { holdId: HOLD.toUpperCase().replace("0X", "0x"), items: ["c", "a"] }, ctx());
    expect(res.status).toBe(200);
    const lines = [{ label: "Line A", amount: parseUnits("0.15", 6) }, { label: "Line C", amount: parseUnits("0.10", 6) }];
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0]!.call.functionName).toBe("capture");
    expect(fake.sent[0]!.call.args).toEqual([HOLD, 250_000n, itemsHash(lines)]);
    expect(res.body).toMatchObject({ ok: true, action: "capture", holdId: HOLD, amount: "250000", itemsHash: itemsHash(lines) });
  });

  it("releases the rest with the capture key", async () => {
    const { desk, fake, first } = setup();
    const res = await desk.act(first.id, "release", { holdId: HOLD }, ctx());
    expect(res.status).toBe(200);
    expect(fake.sent.map((s) => [s.call.functionName, s.call.args])).toEqual([["release", [HOLD]]]);
  });

  it.each([
    [{ holdId: HOLD, items: [] }, "empty list"],
    [{ holdId: HOLD, items: ["a", "a"] }, "repeated line"],
    [{ holdId: HOLD, items: ["zzz"] }, "line not on the price list"],
    [{ holdId: HOLD, items: "a" }, "items not a list"],
    [{ holdId: "0x1234", items: ["a"] }, "short hold id"],
  ] as [unknown, string][])("refuses %j (%s) without sending", async (body, _why) => {
    const { desk, fake, first } = setup();
    const res = await desk.act(first.id, "capture", body, ctx());
    expect([res.status, res.body.error]).toEqual([400, "bad_request"]);
    expect(fake.sent).toHaveLength(0);
  });

  it("serves demo merchants with a key only, and known actions only", async () => {
    const { desk, second, third, first } = setup();
    expect((await desk.act(third.id, "capture", { holdId: HOLD, items: ["a"] }, ctx())).status).toBe(404);
    expect(desk.holds(third.id).status).toBe(404);
    expect((await desk.act(second.id, "capture", { holdId: HOLD, items: ["a"] }, ctx())).status).toBe(503);
    expect((await desk.act(first.id, "refund", { holdId: HOLD }, ctx())).status).toBe(404);
  });

  it("returns the contract's refusal by name and sends nothing", async () => {
    const { desk, fake, first } = setup();
    fake.state.simulateErrors.push(
      new ContractFunctionRevertedError({
        abi: holdVaultAbi,
        functionName: "capture",
        data: encodeErrorResult({ abi: holdVaultAbi, errorName: "ExceedsRemaining", args: [450_000n, 100_000n] }),
      }),
    );
    const res = await desk.act(first.id, "capture", { holdId: HOLD, items: ["a", "b", "c"] }, ctx());
    expect([res.status, res.body.error, res.body.revert]).toEqual([422, "reverted", "ExceedsRemaining"]);
    expect(fake.sent).toHaveLength(0);
  });

  it("limits requests per visitor", async () => {
    const { desk, first } = setup();
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await desk.act(first.id, "release", { holdId: HOLD }, ctx())).status);
    expect(codes).toEqual([200, 200, 200, 429]);
    expect((await desk.act(first.id, "release", { holdId: HOLD }, ctx("198.51.100.8"))).status).toBe(200);
  });

  it("refuses a second request for a hold while the first is being sent", async () => {
    const { config } = setup();
    const fake = fakeChain();
    let unblock!: () => void;
    const gate = new Promise<void>((r) => (unblock = r));
    const slow: RelayChain = { ...fake.chain, simulate: async () => gate };
    const { desk } = setup({ chains: new Map([[config.merchants[0]!.id, slow]]) });
    const first = desk.act(config.merchants[0]!.id, "capture", { holdId: HOLD, items: ["a"] }, ctx());
    const second = await desk.act(config.merchants[0]!.id, "release", { holdId: HOLD }, ctx());
    expect([second.status, second.body.error]).toEqual([409, "in_flight"]);
    unblock();
    expect((await first).status).toBe(200);
    expect((await desk.act(config.merchants[0]!.id, "release", { holdId: HOLD }, ctx())).status).toBe(200);
  });

  it("says the capture key is out of gas instead of a generic failure", async () => {
    const { desk, fake, first } = setup();
    fake.state.sendErrors.push(new Error("insufficient funds for gas * price + value"));
    const res = await desk.act(first.id, "release", { holdId: HOLD }, ctx());
    expect([res.status, res.body.error]).toEqual([503, "merchant_out_of_gas"]);
  });
});
