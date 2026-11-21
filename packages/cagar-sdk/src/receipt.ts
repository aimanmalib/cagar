import { encodeAbiParameters, keccak256, type Hex } from "viem";

export interface ReceiptItem {
  /** English label, the canonical text of the receipt line. */
  label: string;
  /** Base units (6 decimals). */
  amount: bigint;
}

/**
 * `itemsHash` passed to `capture` (ADR 0006): keccak256 of the ABI-encoded `(string label, uint256 amount)[]`.
 * Anyone holding the receipt lines can recompute it and compare with the `Captured` event.
 */
export function itemsHash(items: readonly ReceiptItem[]): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "tuple[]", components: [{ name: "label", type: "string" }, { name: "amount", type: "uint256" }] }],
      [items.map((i) => ({ label: i.label, amount: i.amount }))],
    ),
  );
}

export type ReceiptCheck =
  | { ok: true; total: bigint }
  | { ok: false; reason: "hash_mismatch" | "amount_mismatch"; total: bigint };

/**
 * Check receipt lines against one `Captured` event: the lines must hash to the event's `itemsHash` and add up to
 * its `amount`. A merchant cannot change a line after capture without the hash failing.
 */
export function verifyReceipt(items: readonly ReceiptItem[], captured: { itemsHash: Hex; amount: bigint }): ReceiptCheck {
  const total = items.reduce((sum, i) => sum + i.amount, 0n);
  if (itemsHash(items).toLowerCase() !== captured.itemsHash.toLowerCase()) return { ok: false, reason: "hash_mismatch", total };
  if (total !== captured.amount) return { ok: false, reason: "amount_mismatch", total };
  return { ok: true, total };
}
