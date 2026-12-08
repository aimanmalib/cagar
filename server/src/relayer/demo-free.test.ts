import { describe, expect, it } from "vitest";
import type { OpenHold } from "../indexer/store";
import { nextDemoFree } from "./demo-free";

const GUEST = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const OTHER = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const NOW = 1_800_000_000;
const hold = (over: Partial<OpenHold>): OpenHold => ({
  holdId: `0x${"ab".repeat(32)}`, payer: GUEST, merchant: OTHER, amount: "1000000", captured: "0", expiresAt: NOW + 600, mandateId: null, ...over,
});
const base = { balance: 400_000n, need: 1_000_000n, guest: GUEST, nowSeconds: NOW, keeperSeconds: 60 } as const;

describe("nextDemoFree", () => {
  it("takes the earliest expiry of the demo guest's open holds, plus one keeper round", () => {
    const holds = [hold({ expiresAt: NOW + 540 }), hold({ expiresAt: NOW + 120 })];
    expect(nextDemoFree({ ...base, holds })).toEqual({ retryAt: NOW + 180, retrySeconds: 180 });
  });

  it("walks on when the first hold's uncaptured rest is not enough, and skips other payers and agent holds", () => {
    const holds = [
      hold({ expiresAt: NOW + 60, payer: OTHER }),
      hold({ expiresAt: NOW + 90, mandateId: `0x${"11".repeat(32)}` }),
      hold({ expiresAt: NOW + 120, captured: "900000" }),
      hold({ expiresAt: NOW + 300, payer: GUEST.toLowerCase() as `0x${string}` }),
    ];
    // 0.40 + 0.10 (rest of the first guest hold) < 1.00; + 1.00 at NOW+300 reaches it.
    expect(nextDemoFree({ ...base, holds })).toEqual({ retryAt: NOW + 360, retrySeconds: 360 });
  });

  it("counts an expired hold the keeper has not released yet from now", () => {
    expect(nextDemoFree({ ...base, holds: [hold({ expiresAt: NOW - 30 })] })).toEqual({ retryAt: NOW + 60, retrySeconds: 60 });
  });

  it("promises no time when no open hold brings the wallet back to one hold", () => {
    expect(nextDemoFree({ ...base, holds: [] })).toBeNull();
    expect(nextDemoFree({ ...base, holds: [hold({ captured: "1000000" })] })).toBeNull();
  });
});
