import { describe, expect, it } from "vitest";
import { getAddress } from "viem";
import { planRecycle } from "./recycle";

// Fixed fixtures (6 decimals), never the owner's config values.
const A = getAddress("0x00000000000000000000000000000000000000a1");
const B = getAddress("0x00000000000000000000000000000000000000b2");
const below = 2_000000n;
const target = 5_000000n;
const merchants = (a: bigint, b: bigint) => [
  { id: "a", payout: A, balance: a },
  { id: "b", payout: B, balance: b },
];

describe("planRecycle", () => {
  it("moves nothing while the guest holds at least the threshold", () => {
    expect(planRecycle(below, merchants(9_000000n, 9_000000n), below, target)).toEqual({
      needed: false,
      wanted: 0n,
      transfers: [],
      shortfall: 0n,
    });
  });

  it("tops the guest up to the target from the first merchant that can cover it", () => {
    const plan = planRecycle(1_500000n, merchants(4_000000n, 1_000000n), below, target);
    expect(plan.wanted).toBe(3_500000n);
    expect(plan.transfers).toEqual([{ id: "a", from: A, amount: 3_500000n }]);
    expect(plan.shortfall).toBe(0n);
  });

  it("takes from merchants in order, never more than each holds", () => {
    const plan = planRecycle(0n, merchants(1_200000n, 9_000000n), below, target);
    expect(plan.transfers).toEqual([
      { id: "a", from: A, amount: 1_200000n },
      { id: "b", from: B, amount: 3_800000n },
    ]);
  });

  it("skips empty merchants and reports what nobody could cover", () => {
    const plan = planRecycle(1_000000n, merchants(0n, 250000n), below, target);
    expect(plan.transfers).toEqual([{ id: "b", from: B, amount: 250000n }]);
    expect(plan.shortfall).toBe(3_750000n);
  });

  it("refuses a target below the threshold", () => {
    expect(() => planRecycle(0n, [], target, below)).toThrow(/below the threshold/);
  });
});
