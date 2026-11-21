import { isHex, parseUnits, type Address, type Hex } from "viem";
import { holdVaultAbi, itemsHash, type ReceiptItem } from "@cagar/sdk";
import type { CagarConfig, Deployment } from "../../../scripts/lib/config";
import type { OpenHold } from "../indexer/store";
import type { RelayChain } from "../relayer/chain";
import { RelayError, bad, isOutOfGas, revertName } from "../relayer/errors";
import { createIpResolver } from "../relayer/ip";
import { SlidingWindow, type Clock } from "../relayer/limits";
import { NonceManager } from "../relayer/nonce";
import type { RelayContext, RelayResponse } from "../relayer/relayer";
import { realSleep, withRetry, type Sleep } from "../relayer/retry";

/**
 * The host board's server side (PRD D12, ADR 0013). The demo merchants' capture keys live on the server, so a
 * judge can play the host without a wallet:
 *   GET  /api/host/<merchantId>/holds    open holds of that merchant, from the indexer (no RPC)
 *   POST /api/host/<merchantId>/capture  { holdId, items: [captureItems ids] } → capture with an itemized hash
 *   POST /api/host/<merchantId>/release  { holdId } → give the rest back to the payer
 * Lines come only from the published price list (config captureItems), hashed with their English labels as the
 * receipt page checks them. The contract does every money check (expiry, remaining amount, capture key); a
 * refusal comes back with the contract error name. Only merchants marked `demo` are served.
 */
export interface HostDeskOptions {
  config: CagarConfig;
  addressSet: "aevum" | "local";
  deployment: Deployment;
  /** Merchant id → a chain client that signs with that merchant's capture key. Missing = 503 for that merchant. */
  chains: ReadonlyMap<string, RelayChain>;
  openHolds: () => OpenHold[];
  now?: Clock;
  sleep?: Sleep;
  log?: (line: string) => void;
}

export type HostAction = "capture" | "release";

export function createHostDesk(o: HostDeskOptions) {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? realSleep;
  const log = o.log ?? ((line: string) => console.log(`[host] ${line}`));
  const d = o.config.token.decimals;
  const ips = createIpResolver(o.config.relayer);
  const perIp = new SlidingWindow(o.config.host.perIpPerMinute, 60_000, now);
  const merchants = new Map(o.config.merchants.filter((m) => m.demo).map((m) => [m.id, m] as const));
  const items = new Map(o.config.captureItems.map((it, i) => [it.id, { ...it, order: i }] as const));
  const nonces = new Map([...o.chains].map(([id, chain]) => [id, new NonceManager(() => chain.pendingNonce())] as const));
  const busy = new Set<string>();

  function merchantOf(id: string): { address: Address; chain: RelayChain; nonces: NonceManager } {
    const m = merchants.get(id);
    if (!m) throw new RelayError(404, "not_found", "No demo merchant with this id.");
    const chain = o.chains.get(id);
    if (!chain) throw new RelayError(503, "unavailable", "This merchant cannot sign right now.");
    return { address: m[o.addressSet].merchant, chain, nonces: nonces.get(id)! };
  }

  /** Open holds of one merchant, soonest expiry first, with what is left and whether it has expired. */
  function holds(merchantId: string): RelayResponse {
    try {
      const { address } = merchantOf(merchantId);
      const nowS = Math.floor(now() / 1000);
      const list = o
        .openHolds()
        .filter((h) => h.merchant.toLowerCase() === address.toLowerCase())
        .map((h) => ({ ...h, remaining: (BigInt(h.amount) - BigInt(h.captured)).toString(), expired: h.expiresAt <= nowS }));
      return { status: 200, body: { ok: true, merchantId, now: nowS, holds: list } };
    } catch (e) {
      return failure(e);
    }
  }

  function holdIdFrom(body: Record<string, unknown>): Hex {
    const id = body.holdId;
    if (typeof id !== "string" || !isHex(id) || id.length !== 66) throw bad("holdId must be 32 bytes of hex.");
    return id.toLowerCase() as Hex;
  }

  /** Price-list ids → receipt lines in price-list order (the order does not change the total; it fixes the hash). */
  function linesFrom(body: Record<string, unknown>): ReceiptItem[] {
    const ids = body.items;
    if (!Array.isArray(ids) || ids.length === 0) throw bad("items must list at least one price-list id.");
    if (ids.length > items.size || new Set(ids).size !== ids.length) throw bad("items must be distinct price-list ids.");
    const picked = ids.map((id) => {
      const it = typeof id === "string" ? items.get(id) : undefined;
      if (!it) throw bad(`Unknown price-list id: ${String(id)}.`);
      return it;
    });
    return picked.sort((a, b) => a.order - b.order).map((it) => ({ label: it.label.en, amount: parseUnits(it.amount, d) }));
  }

  async function send(m: ReturnType<typeof merchantOf>, functionName: HostAction, args: readonly unknown[]) {
    const call = { address: o.deployment.holdVault, abi: holdVaultAbi, functionName, args };
    try {
      await withRetry(o.config.relayer.retry, () => m.chain.simulate(call), sleep);
    } catch (e) {
      const name = revertName(e);
      if (name) throw new RelayError(422, "reverted", `The contract refused this request: ${name}.`, name);
      throw e;
    }
    return withRetry(o.config.relayer.retry, () => m.nonces.withNonce((n) => m.chain.send(call, n)), sleep, () => m.nonces.reset());
  }

  async function act(merchantId: string, action: HostAction | string, body: unknown, ctx: RelayContext): Promise<RelayResponse> {
    let lock: string | undefined;
    try {
      if (action !== "capture" && action !== "release") throw new RelayError(404, "not_found", "Unknown host action.");
      const m = merchantOf(merchantId);
      if (!perIp.take(ips.clientIp(ctx.headers, ctx.socketPeer))) throw new RelayError(429, "rate_limited", "Too many requests. Wait a minute.");
      if (typeof body !== "object" || body === null) throw bad("Body must be a JSON object.");
      const fields = body as Record<string, unknown>;
      const holdId = holdIdFrom(fields);
      const lines = action === "capture" ? linesFrom(fields) : [];
      if (busy.has(holdId)) throw new RelayError(409, "in_flight", "A request for this hold is already being sent.");
      busy.add((lock = holdId));
      if (action === "release") {
        const hash = await send(m, "release", [holdId]);
        log(`release ${holdId} sent ${hash}`);
        return { status: 200, body: { ok: true, action, holdId, hash } };
      }
      const amount = lines.reduce((s, l) => s + l.amount, 0n);
      const hash = itemsHash(lines);
      const tx = await send(m, "capture", [holdId, amount, hash]);
      log(`capture ${holdId} ${amount} sent ${tx}`);
      return {
        status: 200,
        body: { ok: true, action, holdId, hash: tx, amount: amount.toString(), itemsHash: hash, lines: lines.map((l) => ({ label: l.label, amount: l.amount.toString() })) },
      };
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
    if (isOutOfGas(e)) {
      log("a capture key is out of gas");
      return { status: 503, body: { ok: false, error: "merchant_out_of_gas", message: "The merchant's key is out of gas. Try again later." } };
    }
    log(`unexpected failure: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    return { status: 502, body: { ok: false, error: "unavailable", message: "The network did not accept the request. Try again." } };
  }

  return { holds, act };
}

export type HostDesk = ReturnType<typeof createHostDesk>;
