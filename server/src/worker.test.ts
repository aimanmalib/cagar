import { afterEach, describe, expect, it, vi } from "vitest";
import type { Indexer, PollResult } from "./indexer/indexer";
import type { Keeper } from "./keeper/keeper";
import { createWorker } from "./worker";

afterEach(() => void vi.useRealTimers());

describe("worker", () => {
  it("polls on its interval, starts the keeper only after a poll reached the chain, and stops cleanly", async () => {
    vi.useFakeTimers();
    const results: PollResult[] = [
      { head: 1, indexed: null, ranges: [], events: 0 },
      { head: 9, indexed: 7, ranges: [[1, 7]], events: 2 },
    ];
    let polls = 0;
    let rounds = 0;
    const indexer: Indexer = { poll: async () => results[Math.min(polls++, 1)]! };
    const keeper = { run: async () => void rounds++, failuresInARow: () => 0 } as unknown as Keeper;
    const worker = createWorker({ indexer, keeper, pollMs: 3000, keeperMs: 60_000, log: () => {} });
    worker.start();
    await vi.advanceTimersByTimeAsync(0);
    expect([polls, rounds]).toEqual([1, 0]);
    await vi.advanceTimersByTimeAsync(3000);
    await vi.advanceTimersByTimeAsync(1);
    expect([polls, rounds]).toEqual([2, 1]);
    await vi.advanceTimersByTimeAsync(60_001);
    expect(polls).toBe(22);
    expect(rounds).toBe(2);
    worker.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect([polls, rounds]).toEqual([22, 2]);
  });

  it("keeps polling after a failed poll", async () => {
    vi.useFakeTimers();
    let polls = 0;
    const indexer: Indexer = {
      poll: async () => {
        polls++;
        throw new Error("rpc down");
      },
    };
    const worker = createWorker({ indexer, keeper: {} as Keeper, pollMs: 3000, keeperMs: 60_000, log: () => {} });
    worker.start();
    await vi.advanceTimersByTimeAsync(9000);
    expect(polls).toBe(4);
    worker.stop();
  });
});
