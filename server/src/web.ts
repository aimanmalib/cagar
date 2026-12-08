import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Address } from "viem";
import { clientsFor } from "../../scripts/lib/chain";
import { CONFIG_URL, deploymentFor, loadConfig, networkByName, readDeployment, type CagarConfig, type WebConfig } from "../../scripts/lib/config";
import { storeFromEnv } from "./env";
import { cachedSources, type Sources } from "./source-check";

/**
 * What the web app needs from the server outside the API routes (ADR 0011): the public part of config/cagar.json
 * for the pages, and the RPC + indexer status behind the banner. Nothing here holds or reads a key.
 */
export interface PublicNetwork {
  name: string;
  chainId: number;
  explorer: string | null;
  tusd8: Address | null;
  contracts: { holdVault: Address; mandateBook: Address; merchantRegistry: Address } | null;
}

export interface PublicConfig {
  token: CagarConfig["token"];
  merchants: { id: string; displayName: string; demo: boolean; inDemoMandate: boolean }[];
  guestHold: CagarConfig["guestHold"];
  captureItems: CagarConfig["captureItems"];
  demoMandate: CagarConfig["demoMandate"];
  /** The console's task box (ADR 0016). */
  agent: { maxTaskChars: number };
  web: WebConfig;
  /** Blocks on top before the indexer stores an event (the receipt page says so while it waits). */
  confirmations: number;
  /** null when CAGAR_NETWORK is not set (e.g. during `next build`). */
  network: PublicNetwork | null;
}

export interface Status {
  rpc: "up" | "down";
  head: number | null;
  indexedBlock: number | null;
  /** off = no indexer data yet; behind = more than web.indexerLagBlocks under the chain head. */
  indexer: "ok" | "behind" | "off";
  /** Explorer source verification per contract (ADR 0053); null = no explorer or no contracts on this network. */
  sources?: Sources | null;
}

function configFrom(env: NodeJS.ProcessEnv): CagarConfig {
  const path = env.CAGAR_CONFIG?.trim();
  return loadConfig(path ? pathToFileURL(isAbsolute(path) ? path : resolve(path)) : CONFIG_URL);
}

function networkFrom(config: CagarConfig, env: NodeJS.ProcessEnv): PublicNetwork | null {
  const name = env.CAGAR_NETWORK?.trim();
  if (!name) return null;
  const n = networkByName(config, name);
  let contracts: PublicNetwork["contracts"] = null;
  try {
    // Same lookup as the API (env.ts): CAGAR_DEPLOYMENT overrides the deployment file of the network.
    const d = env.CAGAR_DEPLOYMENT ? readDeployment(env.CAGAR_DEPLOYMENT) : deploymentFor(n);
    contracts = { holdVault: d.holdVault, mandateBook: d.mandateBook, merchantRegistry: d.merchantRegistry };
  } catch {
    // Not deployed on this network yet: the pages say so instead of failing.
  }
  return { name, chainId: n.chainId, explorer: n.explorer, tusd8: n.tusd8, contracts };
}

export function publicConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PublicConfig {
  const c = configFrom(env);
  return {
    token: c.token,
    merchants: c.merchants.map(({ id, displayName, demo, inDemoMandate }) => ({ id, displayName, demo, inDemoMandate })),
    guestHold: c.guestHold,
    captureItems: c.captureItems,
    demoMandate: c.demoMandate,
    agent: { maxTaskChars: c.agent.maxTaskChars },
    web: c.web,
    confirmations: c.indexer.confirmations,
    network: networkFrom(c, env),
  };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error(`timed out after ${ms} ms`)), ms);
    p.then(
      (v) => (clearTimeout(t), ok(v)),
      (e: unknown) => (clearTimeout(t), fail(e)),
    );
  });
}

/** Ask the RPC for its head and compare it with the indexer's cursor. Never throws. */
export async function readStatus(deps: {
  blockNumber: () => Promise<bigint>;
  indexedBlock: () => number | null;
  timeoutMs: number;
  lagBlocks: number;
}): Promise<Status> {
  let head: number | null = null;
  try {
    head = Number(await withTimeout(deps.blockNumber(), deps.timeoutMs));
  } catch (e) {
    console.error("[status] rpc:", e instanceof Error ? e.message : e);
  }
  let indexedBlock: number | null = null;
  try {
    indexedBlock = deps.indexedBlock();
  } catch {
    // No store configured: the indexer is off.
  }
  const indexer = indexedBlock === null ? "off" : head !== null && head - indexedBlock > deps.lagBlocks ? "behind" : "ok";
  return { rpc: head === null ? "down" : "up", head, indexedBlock, indexer };
}

interface Cached {
  at: number;
  value: Promise<Status>;
}
const KEY = Symbol.for("cagar.status");
const cache = globalThis as Record<symbol, Cached | undefined>;

/**
 * Status for GET /api/status. Every visitor polls it, so one answer is shared for half the poll interval and the
 * public RPC sees at most a couple of calls per interval whatever the number of open tabs.
 */
export function statusFromEnv(env: NodeJS.ProcessEnv = process.env, now = Date.now()): Promise<Status> {
  const c = configFrom(env);
  const hit = cache[KEY];
  if (hit && now - hit.at < (c.web.statusPollSeconds * 1000) / 2) return hit.value;
  const name = env.CAGAR_NETWORK?.trim();
  const n = name ? networkByName(c, name) : null;
  const rpc = n && env.CAGAR_RPC ? { ...n, rpc: env.CAGAR_RPC } : n;
  const chain = readStatus({
    blockNumber: () => (rpc ? clientsFor(rpc).publicClient.getBlockNumber({ cacheTime: 0 }) : Promise.reject(new Error("CAGAR_NETWORK is not set"))),
    indexedBlock: () => storeFromEnv(env).counts().indexedBlock,
    timeoutMs: c.web.rpcTimeoutMs,
    lagBlocks: c.web.indexerLagBlocks,
  });
  const net = networkFrom(c, env);
  const sources = net?.explorer && net.contracts
    ? cachedSources(net.explorer, net.contracts, { ttlSeconds: c.web.sourceCheckSeconds, timeoutMs: c.web.sourceCheckTimeoutMs, now })
    : Promise.resolve(null);
  const value = Promise.all([chain, sources]).then(([s, src]) => ({ ...s, sources: src }));
  cache[KEY] = { at: now, value };
  return value;
}
