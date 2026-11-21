import type { Address } from "viem";

/**
 * Testnet recycling (PRD D17, ADR 0020): what demo merchants captured flows back to the demo guest, so a faucet
 * drip lasts the whole judging window. Pure planning only; scripts/recycle.ts signs and submits.
 */

export interface MerchantBalance {
  id: string;
  payout: Address;
  balance: bigint;
}

export interface RecycleTransfer {
  id: string;
  from: Address;
  amount: bigint;
}

export interface RecyclePlan {
  /** false = the guest holds at least `below`, nothing moves (no volume for its own sake, PRD D15). */
  needed: boolean;
  /** What the guest is short of `target` before any transfer. */
  wanted: bigint;
  transfers: RecycleTransfer[];
  /** What the merchants together could not cover. */
  shortfall: bigint;
}

/**
 * Below `below`, top the guest up to `target`, taking from merchants in config order and never more than a
 * merchant holds. At or above `below`, plan nothing.
 */
export function planRecycle(guest: bigint, merchants: MerchantBalance[], below: bigint, target: bigint): RecyclePlan {
  if (target < below) throw new Error("recycle target is below the threshold");
  if (guest >= below) return { needed: false, wanted: 0n, transfers: [], shortfall: 0n };
  const wanted = target - guest;
  let left = wanted;
  const transfers: RecycleTransfer[] = [];
  for (const m of merchants) {
    if (left === 0n) break;
    const amount = m.balance < left ? m.balance : left;
    if (amount <= 0n) continue;
    transfers.push({ id: m.id, from: m.payout, amount });
    left -= amount;
  }
  return { needed: true, wanted, transfers, shortfall: left };
}

/** EIP-3009 TransferWithAuthorization of tUSD8 (and MockUSD8): the payout key signs, anyone may submit. */
export const transferWithAuthorizationTypes = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;
