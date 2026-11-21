import { describe, expect, it } from "vitest";
import type { IndexerConfig } from "../../../scripts/lib/config";
import { createIndexer } from "./indexer";
import { openStore } from "./store";
import { FakeChain, encodeLog } from "./test-chain";

// Frozen test values, independent of config/cagar.json.
const CONFIG: IndexerConfig = { pollSeconds: 3, chunkBlocks: 100, confirmations: 2, rescanBlocks: 5, activityLimit: 10 };
const PAYER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const MERCHANT = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";
const ZERO = `0x${"0".repeat(64)}` as const;
const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as const;

const authorized = (block: number, hold: number, expiresAt: number, amount = 1_000_000n) =>
  encodeLog(block, 0, "HoldAuthorized", {
    holdId: id(hold), payer: PAYER, merchant: MERCHANT, merchantRef: id(900 + hold), amount, expiresAt: BigInt(expiresAt), mandateId: ZERO,
  });
const captured = (block: number, hold: number, amount: bigint, totalCaptured = amount) =>
  encodeLog(block, 1, "Captured", { holdId: id(hold), amount, itemsHash: id(77), totalCaptured });
const released = (block: number, hold: number, expired: boolean) =>
  encodeLog(block, 2, "Released", { holdId: id(hold), payer: PAYER, amount: 1n, expired });

function setup(startBlock = 10, config = CONFIG) {
  const chain = new FakeChain();
  const store = openStore(":memory:", "31337:0xvault");
  return { chain, store, indexer: createIndexer({ store, chain, startBlock, config }) };
}

describe("indexer", () => {
  it("stores nothing until the deployment block has enough confirmations", async () => {
    const { chain, store, indexer } = setup();
    chain.head = 11;
    expect((await indexer.poll()).indexed).toBeNull();
    expect(chain.calls).toEqual([]);
    expect(store.cursor()).toBeNull();
  });

  it("reads in chunks no larger than chunkBlocks, from the deployment block to head − confirmations", async () => {
    const { chain, store, indexer } = setup();
    chain.add(authorized(15, 1, 5000));
    chain.add(captured(240, 1, 150_000n));
    chain.head = 252;
    const r = await indexer.poll();
    expect(r.indexed).toBe(250);
    for (const [from, to] of chain.calls) expect(to - from + 1).toBeLessThanOrEqual(CONFIG.chunkBlocks);
    expect(chain.calls[0]).toEqual([10, 109]);
    expect(chain.calls.at(-1)![1]).toBe(250);
    // Each later chunk starts inside the previous one (the rescan window), so no block is ever skipped.
    for (let i = 1; i < chain.calls.length; i++) expect(chain.calls[i]![0]).toBeLessThanOrEqual(chain.calls[i - 1]![1] + 1);
    expect(store.openHolds()).toMatchObject([{ holdId: id(1), payer: PAYER, merchant: MERCHANT, amount: "1000000", captured: "150000", expiresAt: 5000 }]);
  });

  it("leaves unconfirmed blocks for a later poll", async () => {
    const { chain, store, indexer } = setup();
    chain.add(authorized(20, 1, 5000));
    chain.head = 21;
    await indexer.poll();
    expect(store.counts().holds).toBe(0);
    chain.head = 22;
    await indexer.poll();
    expect(store.counts().holds).toBe(1);
  });

  it("drops events a reorg removed inside the rescan window and keeps the replacement", async () => {
    const { chain, store, indexer } = setup();
    chain.add(authorized(30, 1, 5000));
    chain.head = 40;
    await indexer.poll();
    expect(store.openHolds().map((h) => h.holdId)).toEqual([id(1)]);
    // Block 36 is replaced: hold 1 never happened, hold 2 did instead.
    chain.byBlock.delete(30);
    chain.add(authorized(36, 2, 6000));
    chain.head = 41;
    await indexer.poll();
    // Block 30 is outside the rescan window (39 − 5 + 1 = 35), so it is kept; 36 is re-read.
    expect(store.openHolds().map((h) => h.holdId)).toEqual([id(1), id(2)]);
    chain.byBlock.delete(36);
    chain.add(authorized(37, 3, 7000));
    chain.head = 42;
    await indexer.poll();
    expect(store.openHolds().map((h) => h.holdId)).toEqual([id(1), id(3)]);
  });

  it("closes a released hold, lists expired open holds and counts activity", async () => {
    const { chain, store, indexer } = setup();
    chain.add(authorized(12, 1, 1000));
    chain.add(authorized(13, 2, 2000));
    chain.add(authorized(14, 3, 3000));
    chain.add(captured(15, 1, 150_000n));
    chain.add(released(16, 1, false));
    chain.add(released(17, 2, true));
    chain.head = 30;
    await indexer.poll();
    expect(store.expiredOpen(2999)).toEqual([]);
    expect(store.expiredOpen(3000).map((h) => h.holdId)).toEqual([id(3)]);
    expect(store.counts()).toEqual({ holds: 3, open: 1, captures: 1, releasedOnExpiry: 1, mandates: 0, indexedBlock: 28 });
    expect(store.holdEvents(id(1)).map((e) => e.kind)).toEqual(["HoldAuthorized", "Captured", "Released"]);
    expect(store.recent(2).map((e) => [e.kind, e.blockNumber])).toEqual([["Released", 17], ["Released", 16]]);
    expect(store.recent(1)[0]!.blockTime).toBe(1_800_000_000 + 17 * 2);
  });

  it("closes a hold captured in full, which emits no Released event", async () => {
    const { chain, store, indexer } = setup();
    chain.add(authorized(12, 1, 1000));
    chain.add(authorized(13, 2, 1000));
    chain.add(captured(14, 1, 400_000n));
    chain.add(captured(15, 1, 600_000n, 1_000_000n));
    chain.add(captured(16, 2, 999_999n));
    chain.head = 30;
    await indexer.poll();
    expect(store.openHolds().map((h) => h.holdId)).toEqual([id(2)]);
    expect(store.expiredOpen(5000).map((h) => h.holdId)).toEqual([id(2)]);
    expect(store.counts()).toMatchObject({ holds: 2, open: 1, captures: 3 });
  });

  it("starts empty when opened for another deployment", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const dir = mkdtempSync(join(tmpdir(), "cagar-store-"));
    try {
      const file = join(dir, "i.sqlite");
      const a = openStore(file, "1:0xa");
      a.replaceFrom(1, 5, [{ ...(await rowOf(authorized(3, 1, 10))) }]);
      a.close();
      const same = openStore(file, "1:0xa");
      expect([same.cursor(), same.counts().holds]).toEqual([5, 1]);
      same.close();
      const other = openStore(file, "1:0xb");
      expect([other.cursor(), other.counts().holds]).toEqual([null, 0]);
      other.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

async function rowOf(log: ReturnType<typeof encodeLog>) {
  const { toRow } = await import("./events");
  return toRow(log, 1)!;
}
