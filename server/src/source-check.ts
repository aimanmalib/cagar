import type { Address } from "viem";

/** The three Cagar contracts, by the key the network config uses. */
export type ContractKey = "holdVault" | "mandateBook" | "merchantRegistry";

/**
 * Whether the explorer shows verified source for each contract (ADR 0053). true = the explorer's
 * GET /api/v2/smart-contracts/<address> answered `is_verified: true`; false = it did not, could not be read, or
 * timed out. The home page shows "Source verified" for true and "Bytecode matches source" otherwise, so the badge
 * changes by itself once the source is verified, without a deploy.
 */
export type Sources = Record<ContractKey, boolean>;

export type FetchLike = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** Read one contract's flag. Never throws: any failure is "not verified". */
export async function isVerified(explorer: string, address: Address, fetcher: FetchLike, timeoutMs: number): Promise<boolean> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetcher(`${explorer.replace(/\/+$/, "")}/api/v2/smart-contracts/${address}`, { signal: ctl.signal, headers: { accept: "application/json" } });
    if (!res.ok) return false;
    const body = (await res.json()) as { is_verified?: unknown } | null;
    return body?.is_verified === true;
  } catch (e) {
    console.error("[sources] explorer:", e instanceof Error ? e.message.split("\n")[0] : e);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function readSources(explorer: string, contracts: Record<ContractKey, Address>, fetcher: FetchLike, timeoutMs: number): Promise<Sources> {
  const keys = Object.keys(contracts) as ContractKey[];
  const flags = await Promise.all(keys.map((k) => isVerified(explorer, contracts[k], fetcher, timeoutMs)));
  return Object.fromEntries(keys.map((k, i) => [k, flags[i]])) as Sources;
}

interface Cached {
  at: number;
  key: string;
  value: Promise<Sources>;
}
const KEY = Symbol.for("cagar.sources");
const cache = globalThis as Record<symbol, Cached | undefined>;

/** readSources shared by every visitor for `ttlSeconds`, so the explorer sees three requests per interval at most. */
export function cachedSources(
  explorer: string,
  contracts: Record<ContractKey, Address>,
  opts: { ttlSeconds: number; timeoutMs: number; now?: number; fetcher?: FetchLike },
): Promise<Sources> {
  const now = opts.now ?? Date.now();
  const key = `${explorer}|${Object.values(contracts).join(",")}`;
  const hit = cache[KEY];
  if (hit && hit.key === key && now - hit.at < opts.ttlSeconds * 1000) return hit.value;
  const value = readSources(explorer, contracts, opts.fetcher ?? (fetch as unknown as FetchLike), opts.timeoutMs);
  cache[KEY] = { at: now, key, value };
  return value;
}

/** Test helper: forget the shared answer. */
export function resetSourcesCache(): void {
  cache[KEY] = undefined;
}
