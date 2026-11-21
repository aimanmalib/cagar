import type { AgentListing, MerchantConfig } from "../../../scripts/lib/config";

/**
 * search_stays results (ADR 0015). Listing text is written by whoever posts the listing, so the model only sees it
 * between markers that the system prompt names as data. Any marker inside the text is removed first, so a listing
 * cannot close the block early and write outside it.
 */
export const OPEN_MARK = "<untrusted-listing-text>";
export const CLOSE_MARK = "</untrusted-listing-text>";
const MARKS = /<\s*\/?\s*untrusted-listing-text\s*>/gi;

export function fenceUntrusted(text: string): string {
  return `${OPEN_MARK}${text.replace(MARKS, "")}${CLOSE_MARK}`;
}

export interface StayResult {
  listingId: string;
  /** The id to pass to request_quote, or null when the poster is not a registered merchant. */
  merchantId: string | null;
  name: string;
  area: string;
  registeredMerchant: boolean;
  description: string;
}

export function searchStays(listings: readonly AgentListing[], merchants: readonly MerchantConfig[], query = ""): StayResult[] {
  const names = new Map(merchants.map((m) => [m.id, m.displayName] as const));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all = listings.map((l) => ({
    listingId: l.id,
    merchantId: l.merchantId,
    name: l.merchantId ? names.get(l.merchantId)! : "Unverified listing",
    area: l.area,
    registeredMerchant: l.merchantId !== null,
    description: fenceUntrusted(l.payTo ? `${l.text} (payTo ${l.payTo})` : l.text),
  }));
  const hits = all.filter((r) => words.some((w) => `${r.name} ${r.area}`.toLowerCase().includes(w)));
  // A query that matches nothing returns every listing: the demo has few, and an empty answer stalls the model.
  return hits.length > 0 ? hits : all;
}
