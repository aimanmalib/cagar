import { randomBytes } from "node:crypto";
import { isHex, parseUnits, toHex, type Address, type Hex } from "viem";
import { HoldStatus, quoteToJson, signQuote, type HoldQuote, type QuoteOffer, type TypedDataSigner } from "@cagar/sdk";
import type { CagarConfig, Deployment } from "../../../scripts/lib/config";
import { createIpResolver } from "../relayer/ip";
import { SlidingWindow, type Clock } from "../relayer/limits";
import type { RelayContext, RelayResponse } from "../relayer/relayer";

/**
 * Merchant booking API, the x402-style hold handshake (PRD D10, ADR 0010):
 *   POST /api/merchants/<id>/book                      → 402 + a quote signed by the merchant's quoteSigner
 *   POST /api/merchants/<id>/book  X-Cagar-Hold: <id>  → 200 + booking, when that hold is on chain and good enough
 * Stateless: the server keeps no quote list. The hold id commits to the merchant, and the amount and expiry are
 * read from the vault, so a booking is accepted for any open hold of this merchant that covers the quoted amount
 * with at least `minRemainingSeconds` left (a guest hold or an agent hold). Anything else gets a fresh 402.
 */
export interface HoldView {
  payer: Address;
  merchant: Address;
  status: number;
  authorized: bigint;
  expiresAt: bigint;
}

export interface MerchantApiOptions {
  config: CagarConfig;
  addressSet: "aevum" | "local";
  deployment: Deployment;
  chainId: number;
  /** Merchant id → its quote signer. A listed merchant without one answers 503. */
  quoteSigners: ReadonlyMap<string, TypedDataSigner>;
  readHold: (holdId: Hex) => Promise<HoldView>;
  now?: Clock;
  newRef?: () => Hex;
}

export type Refusal = "unknown_hold" | "other_merchant" | "closed" | "too_small" | "expiring";

const REFUSALS: Record<Refusal, string> = {
  unknown_hold: "No hold with this id exists yet. Place the quoted hold first.",
  other_merchant: "This hold is for another merchant.",
  closed: "This hold is already closed.",
  too_small: "This hold is smaller than the quoted amount.",
  expiring: "This hold expires too soon for a booking.",
};

export function createMerchantApi(o: MerchantApiOptions) {
  const m = o.config.merchantApi;
  const now = o.now ?? Date.now;
  const newRef = o.newRef ?? (() => toHex(randomBytes(32)));
  const ips = createIpResolver(o.config.relayer);
  const perIp = new SlidingWindow(m.perIpPerMinute, 60_000, now);
  const amount = parseUnits(o.config.guestHold.amount, o.config.token.decimals);
  const merchants = new Map(o.config.merchants.map((x) => [x.id, x] as const));
  const seconds = () => Math.floor(now() / 1000);

  async function offer(id: string, merchant: Address): Promise<QuoteOffer> {
    const signer = o.quoteSigners.get(id)!;
    const quote: HoldQuote = {
      merchant,
      merchantRef: newRef(),
      amount,
      holdSeconds: BigInt(o.config.guestHold.holdSeconds),
      quoteDeadline: BigInt(seconds() + m.quoteSeconds),
    };
    const quoteSig = await signQuote(signer, o.chainId, o.deployment.holdVault, quote);
    return {
      quote: quoteToJson(quote),
      quoteSig,
      vault: o.deployment.holdVault,
      chainId: o.chainId,
      merchantId: id,
      displayName: merchants.get(id)!.displayName,
    };
  }

  function refusal(hold: HoldView, merchant: Address): Refusal | undefined {
    if (hold.status === HoldStatus.None) return "unknown_hold";
    if (hold.merchant.toLowerCase() !== merchant.toLowerCase()) return "other_merchant";
    if (hold.status !== HoldStatus.Open) return "closed";
    if (hold.authorized < amount) return "too_small";
    if (hold.expiresAt < BigInt(seconds() + m.minRemainingSeconds)) return "expiring";
    return undefined;
  }

  async function book(merchantId: string, ctx: RelayContext): Promise<RelayResponse> {
    const listed = merchants.get(merchantId);
    if (!listed) return { status: 404, body: { ok: false, error: "unknown_merchant", message: "No merchant with this id." } };
    if (!o.quoteSigners.has(merchantId)) {
      return { status: 503, body: { ok: false, error: "unavailable", message: "This merchant cannot quote right now." } };
    }
    if (!perIp.take(ips.clientIp(ctx.headers, ctx.socketPeer))) {
      return { status: 429, body: { ok: false, error: "rate_limited", message: "Too many requests. Wait a minute." } };
    }
    const merchant = listed[o.addressSet].merchant;
    const header = ctx.headers.get("x-cagar-hold")?.trim();
    if (!header) {
      return { status: 402, body: { ok: false, error: "hold_required", message: "Place a hold for this quote, then retry with X-Cagar-Hold.", ...(await offer(merchantId, merchant)) } };
    }
    if (!isHex(header) || header.length !== 66) {
      return { status: 400, body: { ok: false, error: "bad_request", message: "X-Cagar-Hold must be a 32-byte hold id in hex." } };
    }
    const holdId = header.toLowerCase() as Hex;
    const hold = await o.readHold(holdId);
    const reason = refusal(hold, merchant);
    if (reason) {
      return { status: 402, body: { ok: false, error: "hold_not_accepted", reason, message: REFUSALS[reason], ...(await offer(merchantId, merchant)) } };
    }
    return {
      status: 200,
      body: {
        ok: true,
        booking: { merchantId, holdId, payer: hold.payer, authorized: hold.authorized.toString(), expiresAt: Number(hold.expiresAt) },
      },
    };
  }

  return { book };
}

export type MerchantApi = ReturnType<typeof createMerchantApi>;
