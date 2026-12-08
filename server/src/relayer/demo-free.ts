import type { Address } from "viem";
import type { OpenHold } from "../indexer/store";

/** When the demo guest can sign its next hold: unix seconds and seconds from now. */
export interface DemoFree {
  retryAt: number;
  retrySeconds: number;
}

/**
 * The real time the demo guest wallet can cover one more guest hold (ADR 0054). The guest's open holds give their
 * uncaptured remainder back when they expire and the keeper releases them (within one keeper round). Walking the
 * guest's open holds by expiry, the answer is the first expiry at which the balance plus everything returned so far
 * reaches one hold, plus one keeper round. Null = no open guest hold brings the wallet back to one hold, so the
 * wallet has to be refilled and no time can be promised.
 */
export function nextDemoFree(o: {
  balance: bigint;
  need: bigint;
  guest: Address;
  holds: readonly OpenHold[];
  nowSeconds: number;
  keeperSeconds: number;
}): DemoFree | null {
  const guest = o.guest.toLowerCase();
  const mine = o.holds
    .filter((h) => h.payer.toLowerCase() === guest && h.mandateId === null)
    .sort((a, b) => a.expiresAt - b.expiresAt);
  let total = o.balance;
  for (const h of mine) {
    total += BigInt(h.amount) - BigInt(h.captured);
    if (total >= o.need) {
      const retryAt = Math.max(h.expiresAt, o.nowSeconds) + o.keeperSeconds;
      return { retryAt, retrySeconds: retryAt - o.nowSeconds };
    }
  }
  return null;
}
