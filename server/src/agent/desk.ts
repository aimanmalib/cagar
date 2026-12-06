import { randomBytes } from "node:crypto";
import { isHex, toHex, type Address, type Hex } from "viem";
import type { Mandate, RegisterMandateBody, RevokeBody } from "@cagar/sdk";
import type { CagarConfig } from "../../../scripts/lib/config";
import { RelayError } from "../relayer/errors";
import { createIpResolver } from "../relayer/ip";
import { SlidingWindow, type Clock } from "../relayer/limits";
import type { RelayContext, RelayResponse } from "../relayer/relayer";
import { demoMandate } from "./mandate";

/**
 * The console's mandate card on the server (PRD D7, D12; ADR 0016). The demo owner's testnet key lives here, so a
 * judge can give the agent a mandate without a wallet:
 *   POST /api/agent/mandate              register a fresh demo mandate (config demoMandate) in one relayed
 *                                        permit-and-register transaction; per visitor IP per day
 *   GET  /api/agent/mandate/<id>         the mandate's terms, open exposure and whether it is revoked, read from chain
 *   POST /api/agent/mandate/<id>/revoke  the demo owner signs Revoke(mandateId, deadline) and the relayer submits
 *                                        revokeWithSig, so the owner's key needs no gas (ADR 0043)
 * Only mandates of the demo owner naming this server's agent can be revoked here.
 */
export interface MandateReads {
  mandateOf(mandateId: Hex): Promise<Mandate>;
  isRevoked(mandateId: Hex): Promise<boolean>;
  openExposure(mandateId: Hex): Promise<bigint>;
}

export interface MandateDeskOptions {
  config: CagarConfig;
  addressSet: "aevum" | "local";
  mandateBook: Address;
  owner: Address;
  agent: Address;
  /** The owner's permit + mandate signatures for one mandate (signMandateWithPermit). */
  signRegister(m: Mandate, deadline: bigint): Promise<RegisterMandateBody>;
  /** The relayer's permit-and-register. */
  relayRegister(body: RegisterMandateBody, ctx: RelayContext): Promise<RelayResponse>;
  /** The owner's Revoke signature for one mandate (signRevoke). */
  signRevoke(mandateId: Hex, deadline: bigint): Promise<RevokeBody>;
  /** The relayer's revoke-with-sig. */
  relayRevoke(body: RevokeBody, ctx: RelayContext): Promise<RelayResponse>;
  reads: MandateReads;
  now?: Clock;
  newSalt?: () => Hex;
  log?: (line: string) => void;
}

const DAY = 86_400_000;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export function createMandateDesk(o: MandateDeskOptions) {
  const now = o.now ?? Date.now;
  const log = o.log ?? ((line: string) => console.log(`[mandate] ${line}`));
  const newSalt = o.newSalt ?? (() => toHex(randomBytes(32)));
  const ips = createIpResolver(o.config.relayer);
  const createPerIp = new SlidingWindow(o.config.agent.mandatesPerIpPerDay, DAY, now);
  const revokePerIp = new SlidingWindow(o.config.relayer.perIpPerMinute, 60_000, now);
  const merchantIds = new Map(o.config.merchants.map((m) => [m[o.addressSet].merchant.toLowerCase(), m.id] as const));
  const busy = new Set<string>();

  function idFrom(raw: string): Hex {
    if (!isHex(raw) || raw.length !== 66) throw new RelayError(400, "bad_request", "Mandate id must be 32 bytes of hex.");
    return raw.toLowerCase() as Hex;
  }

  /** MandateBook.mandateOf answers a zero mandate for an unknown id. */
  async function mandateOf(id: Hex): Promise<Mandate> {
    const m = await o.reads.mandateOf(id);
    if (/^0x0{40}$/i.test(m.owner)) throw new RelayError(404, "not_found", "No mandate with this id is registered.");
    return m;
  }

  async function create(ctx: RelayContext): Promise<RelayResponse> {
    try {
      if (!createPerIp.take(ips.clientIp(ctx.headers, ctx.socketPeer))) {
        throw new RelayError(429, "rate_limited", "This network created today's demo mandates. Try again tomorrow.");
      }
      const nowS = Math.floor(now() / 1000);
      const m = demoMandate(o.config, o.addressSet, o.owner, o.agent, nowS, newSalt());
      const body = await o.signRegister(m, BigInt(nowS + o.config.relayer.maxSignatureSeconds));
      const res = await o.relayRegister(body, ctx);
      if (res.status === 200) log(`created ${String(res.body.mandateId)} in ${String(res.body.hash)}`);
      return res;
    } catch (e) {
      return failure(e);
    }
  }

  async function view(raw: string): Promise<RelayResponse> {
    try {
      const id = idFrom(raw);
      const m = await mandateOf(id);
      const [revoked, exposure] = await Promise.all([o.reads.isRevoked(id), o.reads.openExposure(id)]);
      return {
        status: 200,
        body: {
          ok: true,
          mandateId: id,
          owner: m.owner,
          agent: m.agent,
          demo: same(m.owner, o.owner) && same(m.agent, o.agent),
          maxPerHold: m.maxPerHold.toString(),
          maxOpenExposure: m.maxOpenExposure.toString(),
          openExposure: exposure.toString(),
          maxHoldSeconds: Number(m.maxHoldSeconds),
          validUntil: Number(m.validUntil),
          merchants: m.merchants.map((a) => ({ address: a, merchantId: merchantIds.get(a.toLowerCase()) ?? null })),
          revoked,
        },
      };
    } catch (e) {
      return failure(e);
    }
  }

  async function revoke(raw: string, ctx: RelayContext): Promise<RelayResponse> {
    let lock: Hex | undefined;
    try {
      const id = idFrom(raw);
      if (!revokePerIp.take(ips.clientIp(ctx.headers, ctx.socketPeer))) throw new RelayError(429, "rate_limited", "Too many requests. Wait a minute.");
      const m = await mandateOf(id);
      if (!same(m.owner, o.owner) || !same(m.agent, o.agent)) {
        throw new RelayError(403, "not_demo", "Only the demo owner's mandates can be revoked here; other owners revoke with their own wallet.");
      }
      if (busy.has(id)) throw new RelayError(409, "in_flight", "This mandate is already being revoked.");
      busy.add((lock = id));
      const body = await o.signRevoke(id, BigInt(Math.floor(now() / 1000) + o.config.relayer.maxSignatureSeconds));
      const res = await o.relayRevoke(body, ctx);
      if (res.status !== 200) return res;
      log(`revoke ${id} sent ${String(res.body.hash)}`);
      return { status: 200, body: { ok: true, action: "revoke", mandateId: id, hash: res.body.hash } };
    } catch (e) {
      return failure(e);
    } finally {
      if (lock) busy.delete(lock);
    }
  }

  function failure(e: unknown): RelayResponse {
    if (e instanceof RelayError) {
      return { status: e.status, body: { ok: false, error: e.code, message: e.message, ...(e.revert ? { revert: e.revert } : {}) } };
    }
    log(`unexpected failure: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    return { status: 502, body: { ok: false, error: "unavailable", message: "The network did not accept the request. Try again." } };
  }

  return { create, view, revoke };
}

export type MandateDesk = ReturnType<typeof createMandateDesk>;
