import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import type { HoldQuote, Mandate } from "./typed-data";

/**
 * JSON forms of the signed structs. Amounts and times are decimal strings (amounts exceed 2^53), addresses and
 * hashes are hex. These are the bodies the relayer accepts and the 402 response returns.
 */
export interface QuoteJson {
  merchant: Address;
  merchantRef: Hex;
  amount: string;
  holdSeconds: string;
  quoteDeadline: string;
}

export interface MandateJson {
  owner: Address;
  agent: Address;
  maxPerHold: string;
  maxOpenExposure: string;
  maxHoldSeconds: string;
  validUntil: string;
  merchants: Address[];
  salt: Hex;
}

/** POST /api/relay/authorize */
export interface AuthorizeBody {
  terms: { merchant: Address; merchantRef: Hex; payer: Address; amount: string; expiresAt: string };
  validAfter: string;
  validBefore: string;
  signature: Hex;
}

/** POST /api/relay/agent-hold */
export interface AgentHoldBody {
  mandateId: Hex;
  quote: QuoteJson;
  quoteSig: Hex;
  requestDeadline: string;
  agentSig: Hex;
}

/** POST /api/relay/register-mandate (no permit) or /api/relay/permit-and-register (with permit). */
export interface RegisterMandateBody {
  mandate: MandateJson;
  ownerSig: Hex;
  permit?: { value: string; deadline: string; signature: Hex };
}

/** POST /api/relay/revoke-with-sig: the owner's signed revoke, submitted by the relayer. */
export interface RevokeBody {
  mandateId: Hex;
  deadline: string;
  ownerSig: Hex;
}

/** The 402 body of POST /api/merchants/<id>/book (PRD D10). */
export interface QuoteOffer {
  quote: QuoteJson;
  quoteSig: Hex;
  vault: Address;
  chainId: number;
  merchantId: string;
  displayName: string;
}

export function quoteToJson(q: HoldQuote): QuoteJson {
  return {
    merchant: q.merchant,
    merchantRef: q.merchantRef,
    amount: q.amount.toString(),
    holdSeconds: q.holdSeconds.toString(),
    quoteDeadline: q.quoteDeadline.toString(),
  };
}

function whole(v: unknown, field: string): bigint {
  if (typeof v !== "string" || !/^\d{1,78}$/.test(v)) throw new Error(`${field} must be a whole number as a string`);
  return BigInt(v);
}

export function quoteFromJson(j: QuoteJson): HoldQuote {
  if (typeof j?.merchant !== "string" || !isAddress(j.merchant, { strict: false })) throw new Error("quote.merchant must be an address");
  if (typeof j.merchantRef !== "string" || !isHex(j.merchantRef) || j.merchantRef.length !== 66) {
    throw new Error("quote.merchantRef must be 32 bytes of hex");
  }
  return {
    merchant: getAddress(j.merchant),
    merchantRef: j.merchantRef,
    amount: whole(j.amount, "quote.amount"),
    holdSeconds: whole(j.holdSeconds, "quote.holdSeconds"),
    quoteDeadline: whole(j.quoteDeadline, "quote.quoteDeadline"),
  };
}

export function mandateToJson(m: Mandate): MandateJson {
  return {
    owner: m.owner,
    agent: m.agent,
    maxPerHold: m.maxPerHold.toString(),
    maxOpenExposure: m.maxOpenExposure.toString(),
    maxHoldSeconds: m.maxHoldSeconds.toString(),
    validUntil: m.validUntil.toString(),
    merchants: [...m.merchants],
    salt: m.salt,
  };
}
