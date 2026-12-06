import { getAddress, isAddress, isHex, parseSignature, parseUnits, type Abi, type Address, type Hex } from "viem";
import { holdIdOf, holdVaultAbi } from "@cagar/sdk";
import { mandateBookAbi } from "@cagar/sdk";
import { bad } from "./errors";

/**
 * The relayer's allowlist (PRD D6, plus revokeWithSig by ADR 0043): the only contract functions it will pay gas for, and the checks each
 * request must pass before it is even simulated. Anything else is refused here.
 */
export const RELAYED_FUNCTIONS = {
  authorize: "authorizeWithReceive",
  "register-mandate": "registerMandate",
  "permit-and-register": "permitAndRegister",
  "agent-hold": "authorizeByAgent",
  "release-expired": "releaseExpired",
  "revoke-with-sig": "revokeWithSig",
} as const;
export type SignedAction = keyof typeof RELAYED_FUNCTIONS;
export type Action = SignedAction | "demo-authorize";

export interface Limits {
  /** Base units; a guest hold above this is refused (keeps the relayer from fronting huge test holds). */
  maxGuestHold: bigint;
  maxSignatureSeconds: number;
  maxHoldSeconds: number;
}

export interface Contracts {
  holdVault: Address;
  mandateBook: Address;
}

/** A call the relayer will simulate and send. `key` resolves the idempotency key (may read the chain). */
export interface RelayCall {
  action: SignedAction;
  address: Address;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
  /** Rate-limit bucket for the paying side: the payer, the mandate owner, or the hold for a release. */
  payer: string;
  key: { holdId: Hex } | { mandate: MandateArg } | { revoke: Hex };
}

export interface MandateArg {
  owner: Address;
  agent: Address;
  maxPerHold: bigint;
  maxOpenExposure: bigint;
  maxHoldSeconds: bigint;
  validUntil: bigint;
  merchants: readonly Address[];
  salt: Hex;
}

type Body = Record<string, unknown>;
const MAX_UINT = { 64: 2n ** 64n - 1n, 128: 2n ** 128n - 1n, 256: 2n ** 256n - 1n } as const;

function obj(v: unknown, field: string): Body {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw bad(`${field} must be an object`);
  return v as Body;
}
function address(v: unknown, field: string): Address {
  if (typeof v !== "string" || !isAddress(v, { strict: false })) throw bad(`${field} must be an address`);
  return getAddress(v);
}
function bytes32(v: unknown, field: string): Hex {
  if (typeof v !== "string" || !isHex(v) || v.length !== 66) throw bad(`${field} must be 32 bytes of hex`);
  return v.toLowerCase() as Hex;
}
/** Decimal string of base units (never a JS number: amounts exceed 2^53). */
function uint(v: unknown, field: string, bits: 64 | 128 | 256): bigint {
  if (typeof v !== "string" || !/^\d{1,78}$/.test(v)) throw bad(`${field} must be a whole number as a string`);
  const n = BigInt(v);
  if (n > MAX_UINT[bits]) throw bad(`${field} is too large`);
  return n;
}
function signature(v: unknown, field: string): Hex {
  if (typeof v !== "string" || !isHex(v) || (v.length !== 132 && v.length !== 130)) throw bad(`${field} must be a 65-byte signature`);
  return v as Hex;
}
function vrs(sig: Hex, field: string): { v: number; r: Hex; s: Hex } {
  try {
    const { v, r, s, yParity } = parseSignature(sig);
    return { v: v !== undefined ? Number(v) : 27 + (yParity ?? 0), r, s };
  } catch {
    throw bad(`${field} is not a valid signature`);
  }
}

export interface ParseContext {
  now: number;
  limits: Limits;
  contracts: Contracts;
  /** Merchant addresses listed in config/cagar.json for this network. */
  merchants: ReadonlySet<Address>;
}

function knownMerchant(ctx: ParseContext, merchant: Address, field: string): void {
  if (!ctx.merchants.has(merchant)) throw bad(`${field} is not a merchant this relayer serves`);
}

function signatureWindow(ctx: ParseContext, validBefore: bigint, field: string): void {
  if (validBefore <= BigInt(ctx.now)) throw bad(`${field} has already passed`);
  if (validBefore > BigInt(ctx.now + ctx.limits.maxSignatureSeconds)) {
    throw bad(`${field} is too far ahead (max ${ctx.limits.maxSignatureSeconds} s)`);
  }
}

function parseAuthorize(b: Body, ctx: ParseContext): RelayCall {
  const t = obj(b.terms, "terms");
  const terms = {
    merchant: address(t.merchant, "terms.merchant"),
    merchantRef: bytes32(t.merchantRef, "terms.merchantRef"),
    payer: address(t.payer, "terms.payer"),
    amount: uint(t.amount, "terms.amount", 128),
    expiresAt: uint(t.expiresAt, "terms.expiresAt", 64),
  };
  knownMerchant(ctx, terms.merchant, "terms.merchant");
  if (terms.amount === 0n) throw bad("terms.amount must be above 0");
  if (terms.amount > ctx.limits.maxGuestHold) throw bad("terms.amount is above the relayer's hold limit");
  if (terms.expiresAt <= BigInt(ctx.now)) throw bad("terms.expiresAt has already passed");
  if (terms.expiresAt > BigInt(ctx.now + ctx.limits.maxHoldSeconds)) throw bad("terms.expiresAt is too far ahead");
  const validAfter = uint(b.validAfter, "validAfter", 256);
  const validBefore = uint(b.validBefore, "validBefore", 256);
  signatureWindow(ctx, validBefore, "validBefore");
  const { v, r, s } = vrs(signature(b.signature, "signature"), "signature");
  return {
    action: "authorize",
    address: ctx.contracts.holdVault,
    abi: holdVaultAbi,
    functionName: RELAYED_FUNCTIONS.authorize,
    args: [terms, validAfter, validBefore, v, r, s],
    payer: terms.payer.toLowerCase(),
    key: { holdId: holdIdOf(terms.merchant, terms.merchantRef) },
  };
}

export function parseMandate(v: unknown, ctx: ParseContext): MandateArg {
  const m = obj(v, "mandate");
  if (!Array.isArray(m.merchants) || m.merchants.length === 0 || m.merchants.length > 8) {
    throw bad("mandate.merchants must list 1 to 8 merchants");
  }
  const merchants = m.merchants.map((x, i) => address(x, `mandate.merchants[${i}]`));
  merchants.forEach((x, i) => knownMerchant(ctx, x, `mandate.merchants[${i}]`));
  const validUntil = uint(m.validUntil, "mandate.validUntil", 64);
  if (validUntil <= BigInt(ctx.now)) throw bad("mandate.validUntil has already passed");
  return {
    owner: address(m.owner, "mandate.owner"),
    agent: address(m.agent, "mandate.agent"),
    maxPerHold: uint(m.maxPerHold, "mandate.maxPerHold", 128),
    maxOpenExposure: uint(m.maxOpenExposure, "mandate.maxOpenExposure", 128),
    maxHoldSeconds: uint(m.maxHoldSeconds, "mandate.maxHoldSeconds", 64),
    validUntil,
    merchants,
    salt: bytes32(m.salt, "mandate.salt"),
  };
}

function parseRegister(b: Body, ctx: ParseContext, withPermit: boolean): RelayCall {
  const mandate = parseMandate(b.mandate, ctx);
  const ownerSig = signature(b.ownerSig, "ownerSig");
  const common = { address: ctx.contracts.mandateBook, abi: mandateBookAbi, payer: mandate.owner.toLowerCase(), key: { mandate } };
  if (!withPermit) {
    return { ...common, action: "register-mandate", functionName: RELAYED_FUNCTIONS["register-mandate"], args: [mandate, ownerSig] };
  }
  const p = obj(b.permit, "permit");
  const deadline = uint(p.deadline, "permit.deadline", 256);
  signatureWindow(ctx, deadline, "permit.deadline");
  const permit = { value: uint(p.value, "permit.value", 256), deadline, ...vrs(signature(p.signature, "permit.signature"), "permit.signature") };
  return {
    ...common,
    action: "permit-and-register",
    functionName: RELAYED_FUNCTIONS["permit-and-register"],
    args: [permit, mandate, ownerSig],
  };
}

function parseAgentHold(b: Body, ctx: ParseContext): RelayCall {
  const mandateId = bytes32(b.mandateId, "mandateId");
  const q = obj(b.quote, "quote");
  const quote = {
    merchant: address(q.merchant, "quote.merchant"),
    merchantRef: bytes32(q.merchantRef, "quote.merchantRef"),
    amount: uint(q.amount, "quote.amount", 128),
    holdSeconds: uint(q.holdSeconds, "quote.holdSeconds", 64),
    quoteDeadline: uint(q.quoteDeadline, "quote.quoteDeadline", 64),
  };
  knownMerchant(ctx, quote.merchant, "quote.merchant");
  if (quote.holdSeconds > BigInt(ctx.limits.maxHoldSeconds)) throw bad("quote.holdSeconds is above the relayer's limit");
  const requestDeadline = uint(b.requestDeadline, "requestDeadline", 256);
  signatureWindow(ctx, requestDeadline, "requestDeadline");
  return {
    action: "agent-hold",
    address: ctx.contracts.holdVault,
    abi: holdVaultAbi,
    functionName: RELAYED_FUNCTIONS["agent-hold"],
    args: [mandateId, quote, signature(b.quoteSig, "quoteSig"), requestDeadline, signature(b.agentSig, "agentSig")],
    payer: mandateId,
    key: { holdId: holdIdOf(quote.merchant, quote.merchantRef) },
  };
}

function parseReleaseExpired(b: Body, ctx: ParseContext): RelayCall {
  const holdId = bytes32(b.holdId, "holdId");
  return {
    action: "release-expired",
    address: ctx.contracts.holdVault,
    abi: holdVaultAbi,
    functionName: RELAYED_FUNCTIONS["release-expired"],
    args: [holdId],
    payer: holdId,
    key: { holdId },
  };
}

/** The owner's signed revoke (ADR 0043): MandateBook checks the signature against the mandate's owner. */
function parseRevoke(b: Body, ctx: ParseContext): RelayCall {
  const mandateId = bytes32(b.mandateId, "mandateId");
  const deadline = uint(b.deadline, "deadline", 256);
  signatureWindow(ctx, deadline, "deadline");
  return {
    action: "revoke-with-sig",
    address: ctx.contracts.mandateBook,
    abi: mandateBookAbi,
    functionName: RELAYED_FUNCTIONS["revoke-with-sig"],
    args: [mandateId, deadline, signature(b.ownerSig, "ownerSig")],
    payer: mandateId,
    key: { revoke: mandateId },
  };
}

/** Turn a request body for a signed action into the one call it may make. Throws `bad_request` otherwise. */
export function parseSigned(action: string, body: unknown, ctx: ParseContext): RelayCall {
  const b = obj(body, "body");
  switch (action) {
    case "authorize":
      return parseAuthorize(b, ctx);
    case "register-mandate":
      return parseRegister(b, ctx, false);
    case "permit-and-register":
      return parseRegister(b, ctx, true);
    case "agent-hold":
      return parseAgentHold(b, ctx);
    case "release-expired":
      return parseReleaseExpired(b, ctx);
    case "revoke-with-sig":
      return parseRevoke(b, ctx);
    default:
      throw bad(`Unknown action "${action}"`);
  }
}

export function toBaseUnits(amount: string, decimals: number): bigint {
  return parseUnits(amount, decimals);
}
