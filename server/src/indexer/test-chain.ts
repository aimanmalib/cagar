import { encodeAbiParameters, encodeEventTopics, getAbiItem, keccak256, toHex, type Hex, type Log } from "viem";
import type { IndexerChain } from "./indexer";
import { indexedEventsAbi } from "./events";

/** Test-only: a chain of blocks holding encoded Cagar logs, which tests can reorg. Not used by production code. */
type EventName = (typeof indexedEventsAbi)[number]["name"];

export function encodeLog(block: number, logIndex: number, eventName: EventName, args: Record<string, unknown>): Log {
  const item = getAbiItem({ abi: indexedEventsAbi, name: eventName }) as { inputs: readonly { name: string; type: string; indexed?: boolean }[] };
  const plain = item.inputs.filter((i) => !i.indexed);
  const topics = encodeEventTopics({ abi: indexedEventsAbi, eventName, args } as never) as [Hex, ...Hex[]];
  return {
    address: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
    blockHash: keccak256(toHex(`block-${block}`)),
    blockNumber: BigInt(block),
    data: encodeAbiParameters(plain, plain.map((i) => args[i.name])),
    logIndex,
    transactionHash: keccak256(toHex(`tx-${block}-${logIndex}`)),
    transactionIndex: 0,
    removed: false,
    topics,
  };
}

export class FakeChain implements IndexerChain {
  head = 0;
  readonly byBlock = new Map<number, Log[]>();
  readonly calls: Array<[number, number]> = [];

  add(log: Log): void {
    const n = Number(log.blockNumber);
    this.byBlock.set(n, [...(this.byBlock.get(n) ?? []), log]);
    this.head = Math.max(this.head, n);
  }

  async blockNumber(): Promise<number> {
    return this.head;
  }

  async logs(from: number, to: number): Promise<Log[]> {
    this.calls.push([from, to]);
    const out: Log[] = [];
    for (let n = from; n <= to; n++) out.push(...(this.byBlock.get(n) ?? []));
    return out;
  }

  async blockTime(block: number): Promise<number> {
    return 1_800_000_000 + block * 2;
  }
}
