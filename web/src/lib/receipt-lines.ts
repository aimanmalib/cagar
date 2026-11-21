import { verifyReceipt, type ReceiptItem } from "@cagar/sdk";
import { parseAmount } from "./format";

/** One priced item of the host's list (config captureItems). The English label is the text that is hashed. */
export interface PricedItem {
  id: string;
  amount: string;
  label: { en: string; ms: string };
}

export interface MatchedLines {
  items: PricedItem[];
  /** Base units, equal to the captured amount. */
  total: bigint;
}

/** Longest item list tried: 6 items = 1,956 ordered lists, still instant in a browser. */
const MAX_ITEMS = 6;

/**
 * Find the receipt lines of one capture from the host's published price list (ADR 0012). Every ordered list of
 * distinct items is hashed in the browser the same way the host hashed it for `capture` (keccak256 of the
 * ABI-encoded `(label, amount)[]`) and compared with the `itemsHash` stored on chain. A match proves the lines;
 * no match = the capture used lines that are not on the list, and the page shows the hash alone.
 */
export function matchLines(captured: { itemsHash: `0x${string}`; amount: bigint }, list: readonly PricedItem[], decimals: number): MatchedLines | null {
  const priced = list.slice(0, MAX_ITEMS).map((it) => ({ it, line: { label: it.label.en, amount: parseAmount(it.amount, decimals) } as ReceiptItem }));
  const used = new Array<boolean>(priced.length).fill(false);
  const chosen: typeof priced = [];
  let found: MatchedLines | null = null;

  const walk = (sum: bigint): void => {
    if (found || sum > captured.amount) return;
    if (chosen.length > 0 && sum === captured.amount) {
      const r = verifyReceipt(chosen.map((c) => c.line), captured);
      if (r.ok) {
        found = { items: chosen.map((c) => c.it), total: r.total };
        return;
      }
    }
    for (let i = 0; i < priced.length && !found; i++) {
      if (used[i]) continue;
      used[i] = true;
      chosen.push(priced[i]!);
      walk(sum + priced[i]!.line.amount);
      chosen.pop();
      used[i] = false;
    }
  };
  walk(0n);
  return found;
}
