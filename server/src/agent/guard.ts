import type { Address } from "viem";
import type { HoldQuote, Mandate } from "@cagar/sdk";

/**
 * The tool guard (PRD D9, first of two layers): before the agent's hold request is signed, check it against the
 * mandate the owner registered, read from chain. Refusals use the same names as the contract errors, so the
 * console shows one vocabulary whether the guard or the contract stopped a request. The contract checks all of this
 * again (second layer); the "Assume the model is compromised" switch skips this guard to show that.
 */
export interface GuardInput {
  mandate: Mandate;
  revoked: boolean;
  /** Base units already held under the mandate. */
  openExposure: bigint;
  agent: Address;
  quote: HoldQuote;
  /** Who signed the quote (recovered), and the registered quote signer of the quote's merchant, if it is one. */
  quoteSigner: Address;
  merchantQuoteSigner: Address | undefined;
  /** Unix seconds. */
  now: number;
}

export type GuardRefusal =
  | "MandateRevoked"
  | "MandateExpired"
  | "AgentMismatch"
  | "UnknownMerchant"
  | "MerchantNotAllowed"
  | "OverPerHoldCap"
  | "HoldTooLong"
  | "OverExposureCap"
  | "BadQuoteSig"
  | "QuoteExpired";

const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase();

export function checkHold(g: GuardInput): GuardRefusal | undefined {
  const { mandate: m, quote: q } = g;
  if (g.revoked) return "MandateRevoked";
  if (BigInt(g.now) > m.validUntil) return "MandateExpired";
  if (!same(m.agent, g.agent)) return "AgentMismatch";
  if (!g.merchantQuoteSigner) return "UnknownMerchant";
  if (!m.merchants.some((x) => same(x, q.merchant))) return "MerchantNotAllowed";
  if (q.amount > m.maxPerHold) return "OverPerHoldCap";
  if (q.holdSeconds > m.maxHoldSeconds) return "HoldTooLong";
  if (g.openExposure + q.amount > m.maxOpenExposure) return "OverExposureCap";
  if (!same(g.quoteSigner, g.merchantQuoteSigner)) return "BadQuoteSig";
  if (BigInt(g.now) > q.quoteDeadline) return "QuoteExpired";
  return undefined;
}

export const GUARD_MESSAGES: Record<GuardRefusal, string> = {
  MandateRevoked: "The owner revoked this mandate.",
  MandateExpired: "This mandate has expired.",
  AgentMismatch: "This mandate belongs to another agent.",
  UnknownMerchant: "The payee is not a registered merchant.",
  MerchantNotAllowed: "The mandate does not allow this merchant.",
  OverPerHoldCap: "The amount is above the mandate's limit per hold.",
  HoldTooLong: "The hold would last longer than the mandate allows.",
  OverExposureCap: "Open holds under this mandate would exceed its total limit.",
  BadQuoteSig: "The quote was changed after the merchant signed it.",
  QuoteExpired: "The merchant's quote has expired.",
};
