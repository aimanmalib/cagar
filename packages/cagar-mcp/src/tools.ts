import { formatUnits, type Address, type Hash, type Hex } from "viem";
import {
  CagarApiError, HoldStatus, signAgentHold, type AgentHoldBody, type Booking, type Mandate, type Offer, type RelayResult, type TypedDataSigner,
} from "@cagar/sdk";

/**
 * The three MCP tools (PRD §3.9, ADR 0018) as plain functions, so they can be tested without a transport:
 * - place_hold: ask a merchant for a booking (HTTP 402 + signed quote), sign the agent's hold request for that quote
 *   unchanged, send it through the gasless relayer, wait for the receipt, then confirm the booking with the hold id.
 * - hold_status: read a hold from the vault.
 * - mandate_info: read the owner's mandate, whether it is revoked and how much of it is held right now.
 * The agent key stays in this process. No tool takes an amount, a payee or a duration: the merchant's signed quote is
 * used as is, and the contract enforces the mandate. Results carry addresses, amounts and tx hashes only.
 */

export interface HoldView {
  payer: Address;
  merchant: Address;
  status: number;
  authorized: bigint;
  captured: bigint;
  released: bigint;
  expiresAt: bigint;
  mandateId: Hex;
}

/** What the tools read from the chain. */
export interface McpChain {
  chainId: number;
  holdVault: Address;
  /** An unregistered mandate reads as all zeros. */
  mandateOf(mandateId: Hex): Promise<Mandate>;
  isRevoked(mandateId: Hex): Promise<boolean>;
  openExposure(mandateId: Hex): Promise<bigint>;
  holdOf(holdId: Hex): Promise<HoldView>;
  /** Unix seconds of the latest block: the relayer and the contract judge deadlines by chain time. */
  chainTime(): Promise<number>;
  waitForReceipt(hash: Hash): Promise<"success" | "reverted">;
}

/** The parts of the SDK's HTTP client the tools call. */
export interface McpApi {
  requestQuote(merchantId: string): Promise<Offer>;
  agentHold(body: AgentHoldBody): Promise<RelayResult>;
  book(merchantId: string, holdId: Hex): Promise<Booking>;
}

export interface McpToolDeps {
  api: McpApi;
  chain: McpChain;
  agent: TypedDataSigner;
  /** Used when a tool call names no mandate. */
  defaultMandateId?: Hex;
  token: { symbol: string; decimals: number };
  /** How long the agent's signed hold request stays valid, in seconds. */
  requestSeconds: number;
}

export type ToolResult = { ok: true; result: Record<string, unknown> } | { ok: false; error: string; message: string; revert?: string };

const BYTES32 = /^0x[0-9a-fA-F]{64}$/;
const refuse = (error: string, message: string, revert?: string): ToolResult => ({ ok: false, error, message, ...(revert ? { revert } : {}) });

/** A thrown error as a tool refusal: the server's code and contract error when there is one, otherwise the message. */
function refusal(e: unknown): ToolResult {
  if (e instanceof CagarApiError) return refuse(e.code, e.message, e.revert);
  const message = e instanceof Error ? e.message.split("\n")[0]! : String(e);
  const named = /reverted with the following reason:\s*\n?\s*(\w+)|error: (\w+)\(/.exec(e instanceof Error ? e.message : "");
  return refuse("failed", message, named?.[1] ?? named?.[2]);
}

export function createMcpTools(d: McpToolDeps) {
  const amount = (v: bigint) => `${formatUnits(v, d.token.decimals)} ${d.token.symbol}`;
  const iso = (s: bigint) => new Date(Number(s) * 1000).toISOString();

  function mandateIdFrom(input: { mandateId?: string }): Hex | ToolResult {
    const id = input.mandateId?.trim() || d.defaultMandateId;
    if (!id) return refuse("no_mandate", "No mandateId was given and the server has no default mandate (CAGAR_MANDATE_ID).");
    if (!BYTES32.test(id)) return refuse("bad_input", "mandateId must be 32 bytes of hex.");
    return id.toLowerCase() as Hex;
  }

  async function placeHold(input: { merchantId: string; mandateId?: string }): Promise<ToolResult> {
    const mandateId = mandateIdFrom(input);
    if (typeof mandateId !== "string") return mandateId;
    const merchantId = input.merchantId.trim();
    try {
      const offer = await d.api.requestQuote(merchantId);
      // A quote for another chain or vault would sign a request this vault never sees, or one for a contract we did not pick.
      if (offer.chainId !== d.chain.chainId || offer.vault.toLowerCase() !== d.chain.holdVault.toLowerCase()) {
        return refuse("wrong_vault", `The merchant quoted for vault ${offer.vault} on chain ${offer.chainId}; this server uses ${d.chain.holdVault} on chain ${d.chain.chainId}.`);
      }
      const { holdId, body } = await signAgentHold(d.agent, {
        chainId: d.chain.chainId, holdVault: d.chain.holdVault, mandateId, quote: offer.parsed, quoteSig: offer.quoteSig,
        requestDeadline: BigInt((await d.chain.chainTime()) + d.requestSeconds),
      });
      const sent = await d.api.agentHold(body);
      if ((await d.chain.waitForReceipt(sent.hash)) !== "success") return refuse("reverted", `The hold transaction ${sent.hash} reverted.`);
      const result: Record<string, unknown> = {
        holdId, txHash: sent.hash, merchantId, merchant: offer.displayName, amount: amount(offer.parsed.amount),
        holdSeconds: Number(offer.parsed.holdSeconds), mandateId,
      };
      try {
        const booking = await d.api.book(merchantId, holdId);
        return { ok: true, result: { ...result, booked: true, expiresAt: new Date(booking.expiresAt * 1000).toISOString() } };
      } catch (e) {
        // The hold is on chain either way; it returns to the owner when it expires.
        return { ok: true, result: { ...result, booked: false, bookingError: e instanceof Error ? e.message : String(e) } };
      }
    } catch (e) {
      return refusal(e);
    }
  }

  async function holdStatus(input: { holdId: string }): Promise<ToolResult> {
    const holdId = input.holdId.trim();
    if (!BYTES32.test(holdId)) return refuse("bad_input", "holdId must be 32 bytes of hex.");
    try {
      const h = await d.chain.holdOf(holdId.toLowerCase() as Hex);
      if (h.status === HoldStatus.None) return refuse("unknown_hold", "No hold with this id.");
      return {
        ok: true,
        result: {
          holdId: holdId.toLowerCase(), status: h.status === HoldStatus.Open ? "open" : "closed", payer: h.payer, merchant: h.merchant,
          held: amount(h.authorized), charged: amount(h.captured), returned: amount(h.released),
          remaining: amount(h.status === HoldStatus.Open ? h.authorized - h.captured : 0n),
          expiresAt: iso(h.expiresAt), mandateId: BigInt(h.mandateId) === 0n ? null : h.mandateId,
        },
      };
    } catch (e) {
      return refusal(e);
    }
  }

  async function mandateInfo(input: { mandateId?: string }): Promise<ToolResult> {
    const mandateId = mandateIdFrom(input);
    if (typeof mandateId !== "string") return mandateId;
    try {
      const [m, revoked, open, now] = await Promise.all([
        d.chain.mandateOf(mandateId), d.chain.isRevoked(mandateId), d.chain.openExposure(mandateId), d.chain.chainTime(),
      ]);
      if (BigInt(m.owner) === 0n) return refuse("unknown_mandate", "No mandate with this id is registered.");
      const room = m.maxOpenExposure > open ? m.maxOpenExposure - open : 0n;
      return {
        ok: true,
        result: {
          mandateId, owner: m.owner, agent: m.agent, agentIsThisServer: m.agent.toLowerCase() === d.agent.address.toLowerCase(),
          maxPerHold: amount(m.maxPerHold), maxOpenExposure: amount(m.maxOpenExposure), openExposure: amount(open),
          canStillHold: amount(revoked || BigInt(now) > m.validUntil ? 0n : room),
          maxHoldSeconds: Number(m.maxHoldSeconds), validUntil: iso(m.validUntil), expired: BigInt(now) > m.validUntil, revoked,
          merchants: [...m.merchants],
        },
      };
    } catch (e) {
      return refusal(e);
    }
  }

  return { placeHold, holdStatus, mandateInfo };
}

export type McpTools = ReturnType<typeof createMcpTools>;
