import { describe, expect, it, vi } from "vitest";
import { IdempotencyStore } from "./idempotency";
import { DailyCounter, SlidingWindow } from "./limits";
import { NonceManager } from "./nonce";
import { backoffMs, isTransient, withRetry } from "./retry";

function clock(start = Date.UTC(2026, 10, 21, 12)) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("SlidingWindow", () => {
  it("allows max events per window, then frees slots as they age out", () => {
    const c = clock();
    const w = new SlidingWindow(2, 60_000, c.now);
    expect([w.take("a"), w.take("a"), w.take("a")]).toEqual([true, true, false]);
    expect(w.take("b")).toBe(true);
    c.advance(60_001);
    expect(w.allows("a")).toBe(true);
    expect(w.take("a")).toBe(true);
  });
});

describe("DailyCounter", () => {
  it("resets at the UTC day boundary", () => {
    const c = clock(Date.UTC(2026, 10, 21, 23, 59));
    const d = new DailyCounter(1, c.now);
    d.add();
    expect(d.reached()).toBe(true);
    c.advance(2 * 60_000);
    expect(d.reached()).toBe(false);
  });
});

describe("IdempotencyStore", () => {
  it("refuses a second claim in flight, replays a sent hash, and forgets after the replay window", () => {
    const c = clock();
    const s = new IdempotencyStore(1_000, 10_000, c.now);
    expect(s.claim("k").kind).toBe("claimed");
    expect(s.claim("k").kind).toBe("busy");
    s.complete("k", "0xabc");
    expect(s.claim("k")).toEqual({ kind: "done", sent: { hash: "0xabc", at: c.now() } });
    c.advance(10_001);
    expect(s.claim("k").kind).toBe("claimed");
  });

  it("frees a key that was released or stuck in flight too long", () => {
    const c = clock();
    const s = new IdempotencyStore(1_000, 10_000, c.now);
    s.claim("a");
    s.release("a");
    expect(s.claim("a").kind).toBe("claimed");
    c.advance(1_001);
    expect(s.claim("a").kind).toBe("claimed");
  });
});

describe("NonceManager", () => {
  it("counts up locally and serialises concurrent sends", async () => {
    const pending = vi.fn(async () => 7);
    const m = new NonceManager(pending);
    const seen = await Promise.all([1, 2, 3].map(() => m.withNonce(async (n) => n)));
    expect(seen).toEqual([7, 8, 9]);
    expect(pending).toHaveBeenCalledTimes(1);
  });

  it("re-reads the nonce after a failed send, leaving no gap", async () => {
    let chainNonce = 3;
    const m = new NonceManager(async () => chainNonce);
    await expect(m.withNonce(async () => Promise.reject(new Error("rejected")))).rejects.toThrow("rejected");
    chainNonce = 3;
    expect(await m.withNonce(async (n) => n)).toBe(3);
  });
});

describe("retry", () => {
  const policy = { attempts: 4, baseMs: 100, maxMs: 300 };

  it("classifies transient failures and never retries reverts", () => {
    expect(isTransient(new Error("HTTP request failed. status: 503"))).toBe(true);
    expect(isTransient(new Error("outer", { cause: new Error("fetch failed") }))).toBe(true);
    expect(isTransient(new Error("nonce too low"))).toBe(true);
    expect(isTransient(new Error("execution reverted: HoldExists"))).toBe(false);
    expect(isTransient(new Error("bad input"))).toBe(false);
  });

  it("backs off exponentially up to the cap", () => {
    expect([0, 1, 2, 3].map((a) => backoffMs(policy, a))).toEqual([100, 200, 300, 300]);
  });

  it("retries transient errors with backoff and calls onRetry each time", async () => {
    const waits: number[] = [];
    const onRetry = vi.fn();
    let calls = 0;
    const result = await withRetry(
      policy,
      async () => {
        if (++calls < 3) throw new Error("timed out");
        return "ok";
      },
      async (ms) => void waits.push(ms),
      onRetry,
    );
    expect(result).toBe("ok");
    expect(waits).toEqual([100, 200]);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("gives up after the last attempt and at once on a permanent error", async () => {
    const sleep = async () => {};
    let calls = 0;
    await expect(withRetry(policy, async () => Promise.reject(new Error(`timed out ${++calls}`)), sleep)).rejects.toThrow("timed out 4");
    calls = 0;
    await expect(withRetry(policy, async () => Promise.reject(new Error(`reverted ${++calls}`)), sleep)).rejects.toThrow("reverted 1");
  });
});
