import type { Address, Hash, Hex } from "viem";
import { quoteFromJson, type AgentHoldBody, type AuthorizeBody, type QuoteOffer, type RegisterMandateBody, type RevokeBody } from "./wire";
import type { HoldQuote } from "./typed-data";

/** A refusal from a Cagar server: HTTP status, stable code, plain-English message and, if any, the contract error. */
export class CagarApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly revert?: string,
    readonly body?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CagarApiError";
  }
}

export interface RelayResult {
  ok: true;
  action: string;
  hash: Hash;
  holdId?: Hex;
  mandateId?: Hex;
  /** The same request was sent before; `hash` is the first transaction. */
  replayed?: boolean;
}

export interface Booking {
  merchantId: string;
  holdId: Hex;
  payer: Address;
  /** Base units, decimal string. */
  authorized: string;
  expiresAt: number;
}

/** A 402 offer with the quote already parsed to bigints. */
export interface Offer extends QuoteOffer {
  parsed: HoldQuote;
}

/** The header that carries the hold id when a booking is retried after a 402 (PRD D10). */
export const HOLD_HEADER = "X-Cagar-Hold";

/**
 * HTTP client for a Cagar server: the gasless relayer (`/api/relay/*`), the merchant 402 booking API
 * (`/api/merchants/<id>/book`) and the indexer's read routes. `fetch` defaults to the global one.
 */
export function createCagarClient(o: { baseUrl: string; fetch?: typeof fetch }) {
  const base = o.baseUrl.replace(/\/+$/, "");
  const f = o.fetch ?? fetch;

  async function call(path: string, init: RequestInit = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await f(`${base}${path}`, init);
    let body: Record<string, unknown>;
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      throw new CagarApiError(res.status, "bad_response", `${path} answered ${res.status} without JSON`);
    }
    return { status: res.status, body };
  }

  const refusal = (status: number, b: Record<string, unknown>) =>
    new CagarApiError(
      status,
      typeof b.error === "string" ? b.error : "error",
      typeof b.message === "string" ? b.message : `HTTP ${status}`,
      typeof b.revert === "string" ? b.revert : undefined,
      b,
    );

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    call(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  async function relay(action: string, body: unknown): Promise<RelayResult> {
    const { status, body: b } = await post(`/api/relay/${action}`, body);
    if (status !== 200 || b.ok !== true) throw refusal(status, b);
    return b as unknown as RelayResult;
  }

  return {
    relay,
    /** Guest hold from a payer signature (see `signGuestHold`). */
    authorize: (body: AuthorizeBody) => relay("authorize", body),
    /** "Use demo guest": the server signs as its demo guest wallet. */
    demoAuthorize: (merchantId: string) => relay("demo-authorize", { merchantId }),
    /** Agent hold under a mandate (see `signAgentHold`). */
    agentHold: (body: AgentHoldBody) => relay("agent-hold", body),
    registerMandate: (body: RegisterMandateBody) => relay(body.permit ? "permit-and-register" : "register-mandate", body),
    releaseExpired: (holdId: Hex) => relay("release-expired", { holdId }),
    /** The owner's signed revoke (see `signRevoke`); the relayer pays the gas. */
    revokeWithSig: (body: RevokeBody) => relay("revoke-with-sig", body),
    async relayStatus(): Promise<Record<string, unknown>> {
      return (await call("/api/relay/status")).body;
    },

    /** Step 1 of the booking handshake: no hold yet, so the merchant answers 402 with a signed quote. */
    async requestQuote(merchantId: string): Promise<Offer> {
      const { status, body } = await post(`/api/merchants/${encodeURIComponent(merchantId)}/book`, {});
      if (status !== 402) throw refusal(status, body);
      const offer = body as unknown as QuoteOffer;
      return { ...offer, parsed: quoteFromJson(offer.quote) };
    },
    /** Step 2: retry with the hold id once the hold is on chain. 200 = booked; anything else throws. */
    async book(merchantId: string, holdId: Hex): Promise<Booking> {
      const { status, body } = await post(`/api/merchants/${encodeURIComponent(merchantId)}/book`, {}, { [HOLD_HEADER]: holdId });
      if (status !== 200 || body.ok !== true) throw refusal(status, body);
      return body.booking as Booking;
    },

    async activity(): Promise<{ counts: Record<string, number>; events: Record<string, unknown>[] }> {
      const { status, body } = await call("/api/activity");
      if (status !== 200) throw refusal(status, body);
      return body as { counts: Record<string, number>; events: Record<string, unknown>[] };
    },
    /** Indexed events of one hold, oldest first (the receipt page reads this). */
    async holdEvents(holdId: Hex): Promise<Record<string, unknown>[]> {
      const { status, body } = await call(`/api/holds/${holdId}`);
      if (status !== 200) throw refusal(status, body);
      return body.events as Record<string, unknown>[];
    },
  };
}

export type CagarClient = ReturnType<typeof createCagarClient>;
