import type { PublicConfig } from "@cagar/server";
import { addAmounts, share, subAmounts } from "./format";

/**
 * The demo hold drawn on the home page, from config: the amount a guest holds (guestHold.amount), the demo charge
 * items that fit in it (captureItems, in order), what they add up to, and what comes back by itself. The problem
 * section's slip and the hero's strip (ADR 0056) both draw from this, so they can never show different numbers.
 */
export interface HoldFigures {
  merchant: string;
  held: string;
  items: PublicConfig["captureItems"];
  charged: string;
  back: string;
  /** Share of the hold that is charged, 0..1. */
  chargedShare: number;
}

export function holdFigures(config: Pick<PublicConfig, "token" | "guestHold" | "captureItems" | "web" | "merchants">): HoldFigures {
  const { token, guestHold, captureItems, web, merchants } = config;
  const merchant = merchants.find((m) => m.id === web.judgeListing);
  if (!merchant) throw new Error(`web.judgeListing ${web.judgeListing} is not a merchant`);
  const held = guestHold.amount;
  const items: PublicConfig["captureItems"] = [];
  for (const it of captureItems) {
    const next = addAmounts([...items.map((i) => i.amount), it.amount], token.decimals);
    if (share(next, held, token.decimals) <= 1) items.push(it);
  }
  const charged = addAmounts(items.map((i) => i.amount), token.decimals);
  return {
    merchant: merchant.displayName,
    held,
    items,
    charged,
    back: subAmounts(held, charged, token.decimals),
    chargedShare: share(charged, held, token.decimals),
  };
}

/**
 * What a screen reader hears for a hold bar (the slip's and the hero strip's). The strip may hide its segment text when a
 * segment is too narrow for it, so the full figures live here and the bar carries them as its accessible name.
 */
export function holdBarLabel(f: Pick<HoldFigures, "charged" | "back">, words: { charged: string; returns: string; symbol: string }): string {
  return `${words.charged} ${f.charged}, ${words.returns} ${f.back} ${words.symbol}`;
}
