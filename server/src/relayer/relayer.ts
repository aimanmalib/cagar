import type { Address, LocalAccount } from "viem";
import type { CagarConfig, Deployment } from "../../../scripts/lib/config";
import { HoldStatus } from "@cagar/sdk";
import type { RelayChain } from "./chain";
import type { OpenHold } from "../indexer/store";
import { signDemoAuthorize } from "./demo";
import { nextDemoFree } from "./demo-free";
import { RelayError, bad, isOutOfGas, revertName } from "./errors";
import { IdempotencyStore } from "./idempotency";
import { createIpResolver } from "./ip";
import { DailyCounter, SlidingWindow, type Clock } from "./limits";
import { NonceManager } from "./nonce";
import { parseSigned, toBaseUnits, type Action, type ParseContext, type RelayCall } from "./requests";
import { realSleep, withRetry, type Sleep } from "./retry";

/**
 * The gasless relayer (PRD D6, D7; ADR 0008). It pays gas for the six allowlisted calls in requests.ts and
 * nothing else. For each request, in order:
 *   per-IP limit → parse + allowlist checks → (demo: sign as the demo guest, per-IP daily limit) →
 *   per-payer limit (not for the shared demo guest) → idempotency claim → daily cap → simulate → send (legacy tx,
 *   queued nonce, retried with backoff on transient errors only) → remember the hash for replays.
 */
export interface RelayerOptions {
  config: CagarConfig;
  addressSet: "aevum" | "local";
  deployment: Deployment;
  chain: RelayChain;
  /** Signs "Use demo guest" holds. Absent = demo mode off. */
  demoGuest?: LocalAccount;
  /** Open holds from the indexer, to say when the demo guest is free again (ADR 0054). Absent = no time given. */
  openHolds?: () => readonly OpenHold[];
  now?: Clock;
  sleep?: Sleep;
  log?: (line: string) => void;
}

export interface RelayContext {
  headers: Headers;
  /** Raw socket address, used only when `trustedProxyHops` is 0. */
  socketPeer?: string;
}

export interface RelayResponse {
  status: number;
  body: Record<string, unknown>;
}

const MINUTE = 60_000;
const DAY = 86_400_000;

export function createRelayer(o: RelayerOptions) {
  const r = o.config.relayer;
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? realSleep;
  const log = o.log ?? ((line: string) => console.log(`[relay] ${line}`));
  const ips = createIpResolver(r);
  const perIp = new SlidingWindow(r.perIpPerMinute, MINUTE, now);
  const perPayer = new SlidingWindow(r.perPayerPerMinute, MINUTE, now);
  const demoPerIp = new SlidingWindow(r.demoGuestPerIpPerDay, DAY, now);
  const daily = new DailyCounter(r.dailyTxLimit, now);
  const keys = new IdempotencyStore(r.inFlightSeconds * 1000, r.replaySeconds * 1000, now);
  const nonces = new NonceManager(() => o.chain.pendingNonce());
  const decimals = o.config.token.decimals;
  const merchants = new Map(o.config.merchants.map((m) => [m.id, m[o.addressSet].merchant] as const));
  const parseContext = (): ParseContext => ({
    now: Math.floor(now() / 1000),
    limits: {
      maxGuestHold: toBaseUnits(r.maxGuestHoldAmount, decimals),
      maxSignatureSeconds: r.maxSignatureSeconds,
      maxHoldSeconds: r.maxHoldSeconds,
    },
    contracts: { holdVault: o.deployment.holdVault, mandateBook: o.deployment.mandateBook },
    merchants: new Set<Address>(merchants.values()),
  });

  async function demoBody(body: unknown, ip: string): Promise<unknown> {
    if (!o.demoGuest) throw new RelayError(503, "demo_off", "Demo guest mode is not available on this server.");
    const merchantId = (body as { merchantId?: unknown } | null)?.merchantId;
    const merchant = typeof merchantId === "string" ? merchants.get(merchantId) : undefined;
    if (!merchant) throw bad("merchantId must be one of the listed merchants");
    const hold = o.config.guestHold;
    const amount = toBaseUnits(hold.amount, decimals);
    // Checked before the per-IP count is taken: an empty demo wallet must not use up the visitor's demo holds, and
    // the token's own revert would reach the page as a raw error name (ADR 0052).
    const status = await demoStatus();
    if (status && !status.ready) {
      const when = status.retryAt ? `The next one is free at ${status.retryAt}.` : "It is being refilled.";
      throw new RelayError(503, "demo_guest_low", `All demo deposits are in use. ${when} Or use your own wallet.`, undefined, {
        retryAt: status.retryAt,
        retrySeconds: status.retrySeconds,
      });
    }
    if (!demoPerIp.take(ip)) {
      throw new RelayError(429, "rate_limited", "This network used today's demo holds. Try again tomorrow or use your own wallet.");
    }
    const signed = await signDemoAuthorize(o.demoGuest, {
      chainId: o.chain.chainId,
      token: o.deployment.tusd8,
      holdVault: o.deployment.holdVault,
      merchant,
      amount,
      holdSeconds: hold.holdSeconds,
      signatureSeconds: Math.min(hold.signatureSeconds, r.maxSignatureSeconds),
      now: Math.floor(now() / 1000),
    });
    return signed.body;
  }

  /**
   * Can the demo guest cover one more guest hold, and if not, when (ADR 0054)? Read before the per-IP count is taken,
   * by both "Use demo guest" and GET /api/relay/status (the checkout hides "Place another hold" when not ready).
   */
  async function demoStatus(): Promise<{ ready: boolean; retryAt: string | null; retrySeconds: number | null } | null> {
    if (!o.demoGuest) return null;
    const need = toBaseUnits(o.config.guestHold.amount, decimals);
    const balance = await o.chain.tokenBalance(o.deployment.tusd8, o.demoGuest.address);
    if (balance >= need) return { ready: true, retryAt: null, retrySeconds: null };
    let holds: readonly OpenHold[] = [];
    try {
      holds = o.openHolds?.() ?? [];
    } catch (e) {
      log(`open holds unreadable: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
    const nowSeconds = Math.floor(now() / 1000);
    const free = nextDemoFree({ balance, need, guest: o.demoGuest.address, holds, nowSeconds, keeperSeconds: o.config.keeper.intervalSeconds });
    return free
      ? { ready: false, retryAt: new Date(free.retryAt * 1000).toISOString(), retrySeconds: free.retrySeconds }
      : { ready: false, retryAt: null, retrySeconds: null };
  }

  async function keyOf(call: RelayCall): Promise<string> {
    if ("mandate" in call.key) return `mandate:${await o.chain.mandateIdOf(o.deployment.mandateBook, call.key.mandate)}`;
    if ("revoke" in call.key) return `revoke:${call.key.revoke}`;
    return `${call.action === "release-expired" ? "release" : "hold"}:${call.key.holdId}`;
  }

  async function submit(call: RelayCall, key: string): Promise<RelayResponse> {
    if (daily.reached()) throw new RelayError(503, "daily_limit", "The relayer reached its daily limit. Try again tomorrow.");
    try {
      await withRetry(r.retry, () => o.chain.simulate(call), sleep);
    } catch (e) {
      const name = revertName(e);
      if (name) throw new RelayError(422, "reverted", `The contract refused this request: ${name}.`, name);
      throw e;
    }
    const hash = await withRetry(
      r.retry,
      () => nonces.withNonce((nonce) => o.chain.send(call, nonce)),
      sleep,
      () => nonces.reset(),
    );
    keys.complete(key, hash);
    daily.add();
    log(`${call.action} ${key} sent ${hash}`);
    const id = key.slice(key.indexOf(":") + 1);
    const extra = key.startsWith("mandate:") || key.startsWith("revoke:") ? { mandateId: id } : { holdId: id };
    return { status: 200, body: { ok: true, action: call.action, hash, ...extra } };
  }

  async function handle(action: Action | string, body: unknown, ctx: RelayContext): Promise<RelayResponse> {
    return relay(action, body, ips.clientIp(ctx.headers, ctx.socketPeer));
  }

  /**
   * The keeper's own call (ADR 0009): releaseExpired for one hold, with every check of `handle` except the
   * per-IP limit, which is for visitors (the keeper has no IP and may release many holds in one round).
   */
  function releaseExpired(holdId: string): Promise<RelayResponse> {
    return relay("release-expired", { holdId }, null);
  }

  /** `ip` null = in-process caller (keeper), not subject to the per-IP limit. */
  async function relay(action: Action | string, body: unknown, ip: string | null): Promise<RelayResponse> {
    let key: string | undefined;
    try {
      if (ip !== null && !perIp.take(`ip:${ip}`)) throw new RelayError(429, "rate_limited", "Too many requests. Wait a minute.");
      const signedBody = action === "demo-authorize" ? await demoBody(body, ip ?? "keeper") : body;
      const call = parseSigned(action === "demo-authorize" ? "authorize" : action, signedBody, parseContext());
      // The demo guest is the server's own wallet, shared by every visitor: its holds are limited per visitor IP
      // (perIpPerMinute, demoGuestPerIpPerDay), by the daily cap and by its balance, not by the per-payer window,
      // which would cap all visitors together at perPayerPerMinute demo holds a minute (ADR 0058).
      if (action !== "demo-authorize" && !perPayer.take(`payer:${call.payer}`)) {
        throw new RelayError(429, "rate_limited", "Too many requests for this payer. Wait a minute.");
      }
      const candidate = await keyOf(call);
      const claim = keys.claim(candidate);
      if (claim.kind === "done") {
        return { status: 200, body: { ok: true, action: call.action, hash: claim.sent.hash, replayed: true } };
      }
      if (claim.kind === "busy") throw new RelayError(409, "in_flight", "This request is already being submitted.");
      key = candidate;
      if (call.action === "authorize" || call.action === "agent-hold") {
        const holdId = candidate.slice(5) as `0x${string}`;
        if ((await o.chain.holdStatus(o.deployment.holdVault, holdId)) !== HoldStatus.None) {
          throw new RelayError(409, "hold_exists", "A hold with this reference already exists.", "HoldExists");
        }
      }
      return await submit(call, key);
    } catch (e) {
      if (key) keys.release(key);
      return failure(e);
    }
  }

  function failure(e: unknown): RelayResponse {
    if (e instanceof RelayError) {
      const extra = { ...(e.revert ? { revert: e.revert } : {}), ...e.details };
      return { status: e.status, body: { ok: false, error: e.code, message: e.message, ...extra } };
    }
    if (isOutOfGas(e)) {
      log(`relayer ${o.chain.relayer} is out of gas`);
      return { status: 503, body: { ok: false, error: "relayer_out_of_gas", message: "The relayer is out of gas. Try again later." } };
    }
    log(`unexpected failure: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    return { status: 502, body: { ok: false, error: "unavailable", message: "The network did not accept the request. Try again." } };
  }

  /** Public status for the app: is gasless mode on, and how much of today's cap is used. */
  function info() {
    return {
      enabled: true,
      chainId: o.chain.chainId,
      relayer: o.chain.relayer,
      demoGuest: o.demoGuest?.address ?? null,
      sentToday: daily.sent,
      dailyTxLimit: r.dailyTxLimit,
    };
  }

  /** `info()` plus the demo guest's readiness, for GET /api/relay/status. */
  async function status() {
    return { ...info(), demo: await demoStatus().catch(() => null) };
  }

  return { handle, releaseExpired, info, status };
}

export type Relayer = ReturnType<typeof createRelayer>;
