import { describe, expect, it } from "vitest";
import { itemsHash } from "@cagar/sdk";
import { matchLines, type PricedItem } from "./receipt-lines";

// Frozen price list: set here, not read from the owner's config.
const LIST: PricedItem[] = [
  { id: "a", amount: "0.15", label: { en: "Item A", ms: "Butiran A" } },
  { id: "b", amount: "0.20", label: { en: "Item B", ms: "Butiran B" } },
  { id: "c", amount: "0.10", label: { en: "Item C", ms: "Butiran C" } },
];
const line = (label: string, amount: bigint) => ({ label, amount });

describe("receipt lines from the price list", () => {
  it("finds the exact ordered lines behind an on-chain itemsHash", () => {
    const lines = [line("Item B", 200_000n), line("Item A", 150_000n)];
    const m = matchLines({ itemsHash: itemsHash(lines), amount: 350_000n }, LIST, 6);
    expect(m?.items.map((i) => i.id)).toEqual(["b", "a"]);
    expect(m?.total).toBe(350_000n);
  });

  it("finds a single line", () => {
    const m = matchLines({ itemsHash: itemsHash([line("Item C", 100_000n)]), amount: 100_000n }, LIST, 6);
    expect(m?.items.map((i) => i.id)).toEqual(["c"]);
  });

  it("refuses lines that are not on the list, or a hash that does not match the amount", () => {
    const off = [line("Something else", 350_000n)];
    expect(matchLines({ itemsHash: itemsHash(off), amount: 350_000n }, LIST, 6)).toBeNull();
    const ab = itemsHash([line("Item A", 150_000n), line("Item B", 200_000n)]);
    expect(matchLines({ itemsHash: ab, amount: 300_000n }, LIST, 6)).toBeNull();
  });

  it("does not accept a list whose label was changed after the capture", () => {
    const h = itemsHash([line("Item A", 150_000n)]);
    const edited: PricedItem[] = [{ id: "a", amount: "0.15", label: { en: "Item A (edited)", ms: "x" } }];
    expect(matchLines({ itemsHash: h, amount: 150_000n }, edited, 6)).toBeNull();
  });
});
