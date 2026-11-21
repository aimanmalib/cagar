import type { Address, Log, PublicClient } from "viem";
import type { IndexerConfig } from "../../../scripts/lib/config";
import { indexedEventsAbi, toRow, type EventRow } from "./events";
import type { Store } from "./store";

/** What the indexer needs from a chain; tests pass a fake. */
export interface IndexerChain {
  blockNumber(): Promise<number>;
  /** Logs of the watched contracts in [from, to] (inclusive; the caller keeps the range within chunkBlocks). */
  logs(from: number, to: number): Promise<Log[]>;
  blockTime(block: number): Promise<number>;
}

export function viemIndexerChain(client: PublicClient, contracts: Address[]): IndexerChain {
  return {
    blockNumber: async () => Number(await client.getBlockNumber({ cacheTime: 0 })),
    logs: (from, to) =>
      client.getLogs({ address: contracts, events: indexedEventsAbi, fromBlock: BigInt(from), toBlock: BigInt(to) }) as Promise<Log[]>,
    blockTime: async (block) => Number((await client.getBlock({ blockNumber: BigInt(block) })).timestamp),
  };
}

export interface PollResult {
  head: number;
  /** Highest confirmed block now stored, or null when the deployment block is not yet confirmed. */
  indexed: number | null;
  /** Ranges read this poll (one getLogs call each). */
  ranges: Array<[number, number]>;
  events: number;
}

/**
 * Polling indexer (PRD D11, ADR 0009). Each poll reads from (cursor − rescanBlocks + 1) up to (head − confirmations)
 * in chunks of at most chunkBlocks, and replaces everything stored from the chunk's first block up. Re-reading the
 * last blocks every time is what removes events a short reorg dropped.
 */
export function createIndexer(o: { store: Store; chain: IndexerChain; startBlock: number; config: IndexerConfig }) {
  const { chunkBlocks, confirmations, rescanBlocks } = o.config;

  async function rows(logs: Log[]): Promise<EventRow[]> {
    const times = new Map<number, number>();
    for (const log of logs) {
      const n = Number(log.blockNumber);
      if (log.blockNumber !== null && !times.has(n)) times.set(n, await o.chain.blockTime(n));
    }
    return logs.flatMap((log) => toRow(log, times.get(Number(log.blockNumber)) ?? 0) ?? []);
  }

  async function poll(): Promise<PollResult> {
    const head = await o.chain.blockNumber();
    const safe = head - confirmations;
    const ranges: Array<[number, number]> = [];
    let events = 0;
    let cursor = o.store.cursor();
    for (;;) {
      const from = cursor === null ? o.startBlock : Math.max(o.startBlock, cursor - rescanBlocks + 1);
      const to = Math.min(from + chunkBlocks - 1, safe);
      if (to < from) break;
      const found = await rows(await o.chain.logs(from, to));
      o.store.replaceFrom(from, to, found);
      ranges.push([from, to]);
      events += found.length;
      cursor = to;
      if (to >= safe) break;
    }
    return { head, indexed: cursor, ranges, events };
  }

  return { poll };
}

export type Indexer = ReturnType<typeof createIndexer>;
