import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { openStore } from "../indexer/store";
import { toRow } from "../indexer/events";
import { encodeLog } from "../indexer/test-chain";
import type { RelayResponse } from "../relayer/relayer";
import { createKeeper } from "./keeper";

const PAYER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const MERCHANT = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";
const ZERO = `0x${"0".repeat(64)}` as const;
const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

function storeWith(expiries: number[]) {
  const store = openStore(":memory:", "test");
  const rows = expiries.map((expiresAt, i) =>
    toRow(
      encodeLog(10 + i, 0, "HoldAuthorized", {
        holdId: id(i + 1), payer: PAYER, merchant: MERCHANT, merchantRef: id(500 + i), amount: 1n, expiresAt: BigInt(expiresAt), mandateId: ZERO,
      }),
      1,
    )!,
  );
  store.replaceFrom(1, 100, rows);
  return store;
}

function setup(expiries: number[], respond: (holdId: Hex) => RelayResponse | Promise<RelayResponse>, alertAfterFailures = 3) {
  const calls: Hex[] = [];
  const alerts: string[] = [];
  const keeper = createKeeper({
    store: storeWith(expiries),
    release: async (holdId) => {
      calls.push(holdId);
      return respond(holdId);
    },
    chainTime: async () => 1000,
    alertAfterFailures,
    alert: async (m) => void alerts.push(m),
    log: () => {},
  });
  return { keeper, calls, alerts };
}

const ok = (hash: string, replayed = false): RelayResponse => ({ status: 200, body: { ok: true, hash, ...(replayed ? { replayed } : {}) } });
const refused = (revert: string): RelayResponse => ({ status: 422, body: { ok: false, error: "reverted", revert } });
const down: RelayResponse = { status: 502, body: { ok: false, error: "unavailable" } };

describe("keeper", () => {
  it("releases only open holds at or past their expiry (chain time)", async () => {
    const { keeper, calls } = setup([999, 1000, 1001], (h) => ok(`0xhash${h.slice(-1)}`));
    const round = await keeper.run();
    expect(calls).toEqual([id(1), id(2)]);
    expect(round.released.map((r) => r.holdId)).toEqual([id(1), id(2)]);
    expect(round.failed).toEqual([]);
  });

  it("treats a replay, an already closed hold and an in-flight release as done, not as failures", async () => {
    const answers: RelayResponse[] = [ok("0xa", true), refused("HoldClosed"), { status: 409, body: { ok: false, error: "in_flight" } }];
    const { keeper } = setup([1, 2, 3], () => answers.shift()!);
    const round = await keeper.run();
    expect(round.released).toEqual([{ holdId: id(1), hash: "0xa", replayed: true }]);
    expect(round.skipped.map((s) => s.reason)).toEqual(["HoldClosed", "in_flight"]);
    expect(keeper.failuresInARow()).toBe(0);
  });

  it("alerts once after N failed rounds in a row, and counts again after a good round", async () => {
    let answer: RelayResponse = down;
    const { keeper, alerts } = setup([1], () => answer, 3);
    await keeper.run();
    await keeper.run();
    expect(alerts).toEqual([]);
    await keeper.run();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatch(/3 rounds in a row.*502 unavailable/);
    await keeper.run();
    expect(alerts).toHaveLength(1);
    answer = ok("0xb");
    await keeper.run();
    expect(keeper.failuresInARow()).toBe(0);
    answer = down;
    for (let i = 0; i < 3; i++) await keeper.run();
    expect(alerts).toHaveLength(2);
  });

  it("counts a thrown error or another contract refusal as a failure", async () => {
    const answers: Array<() => RelayResponse> = [() => { throw new Error("rpc down\nstack"); }, () => refused("UnknownHold")];
    const { keeper } = setup([1, 2], () => answers.shift()!());
    const round = await keeper.run();
    expect(round.failed.map((f) => f.reason)).toEqual(["rpc down", "422 reverted UnknownHold"]);
    expect(keeper.failuresInARow()).toBe(1);
  });
});
