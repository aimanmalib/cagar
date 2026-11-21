import { decodeEventLog, parseAbi, type Address, type Hash, type Hex, type Log } from "viem";

/** The events the indexer stores (HoldVault + MandateBook). One row per log; amounts are base-unit decimal strings. */
export const indexedEventsAbi = parseAbi([
  "event HoldAuthorized(bytes32 indexed holdId, address indexed payer, address indexed merchant, bytes32 merchantRef, uint256 amount, uint64 expiresAt, bytes32 mandateId)",
  "event Captured(bytes32 indexed holdId, uint256 amount, bytes32 itemsHash, uint256 totalCaptured)",
  "event Released(bytes32 indexed holdId, address indexed payer, uint256 amount, bool expired)",
  "event MandateRegistered(bytes32 indexed mandateId, address indexed owner, address indexed agent, uint128 maxPerHold, uint128 maxOpenExposure, uint64 maxHoldSeconds, uint64 validUntil, address[] merchants)",
  "event MandateRevokedBy(bytes32 indexed mandateId, address indexed by)",
  "event ExposureChanged(bytes32 indexed mandateId, uint128 openExposure)",
]);

export type EventKind = "HoldAuthorized" | "Captured" | "Released" | "MandateRegistered" | "MandateRevokedBy" | "ExposureChanged";

const ZERO_ID = `0x${"0".repeat(64)}`;

export interface EventRow {
  blockNumber: number;
  logIndex: number;
  blockTime: number;
  txHash: Hash;
  kind: EventKind;
  holdId: Hex | null;
  mandateId: Hex | null;
  /** Payer of a hold, owner of a mandate, or the revoker. */
  account: Address | null;
  merchant: Address | null;
  amount: string | null;
  expiresAt: number | null;
  /** Remaining fields of the event, JSON with bigints as strings. */
  data: Record<string, string | boolean | string[]>;
}

const str = (v: unknown): string => (typeof v === "bigint" ? v.toString() : String(v));

/** Decode one raw log into a row. Logs from other events or contracts return undefined. */
export function toRow(log: Log, blockTime: number): EventRow | undefined {
  if (log.blockNumber === null || log.logIndex === null || log.transactionHash === null) return undefined;
  let decoded;
  try {
    decoded = decodeEventLog({ abi: indexedEventsAbi, data: log.data, topics: log.topics });
  } catch {
    return undefined;
  }
  const base = {
    blockNumber: Number(log.blockNumber),
    logIndex: log.logIndex,
    blockTime,
    txHash: log.transactionHash,
    holdId: null,
    mandateId: null,
    account: null,
    merchant: null,
    amount: null,
    expiresAt: null,
  };
  const a = decoded.args;
  switch (decoded.eventName) {
    case "HoldAuthorized": {
      const args = a as { holdId: Hex; payer: Address; merchant: Address; merchantRef: Hex; amount: bigint; expiresAt: bigint; mandateId: Hex };
      return {
        ...base,
        kind: "HoldAuthorized",
        holdId: args.holdId,
        mandateId: args.mandateId === ZERO_ID ? null : args.mandateId,
        account: args.payer,
        merchant: args.merchant,
        amount: str(args.amount),
        expiresAt: Number(args.expiresAt),
        data: { merchantRef: args.merchantRef },
      };
    }
    case "Captured": {
      const args = a as { holdId: Hex; amount: bigint; itemsHash: Hex; totalCaptured: bigint };
      return { ...base, kind: "Captured", holdId: args.holdId, amount: str(args.amount), data: { itemsHash: args.itemsHash, totalCaptured: str(args.totalCaptured) } };
    }
    case "Released": {
      const args = a as { holdId: Hex; payer: Address; amount: bigint; expired: boolean };
      return { ...base, kind: "Released", holdId: args.holdId, account: args.payer, amount: str(args.amount), data: { expired: args.expired } };
    }
    case "MandateRegistered": {
      const args = a as {
        mandateId: Hex; owner: Address; agent: Address; maxPerHold: bigint; maxOpenExposure: bigint;
        maxHoldSeconds: bigint; validUntil: bigint; merchants: readonly Address[];
      };
      return {
        ...base,
        kind: "MandateRegistered",
        mandateId: args.mandateId,
        account: args.owner,
        expiresAt: Number(args.validUntil),
        data: {
          agent: args.agent,
          maxPerHold: str(args.maxPerHold),
          maxOpenExposure: str(args.maxOpenExposure),
          maxHoldSeconds: str(args.maxHoldSeconds),
          merchants: [...args.merchants],
        },
      };
    }
    case "MandateRevokedBy": {
      const args = a as { mandateId: Hex; by: Address };
      return { ...base, kind: "MandateRevokedBy", mandateId: args.mandateId, account: args.by, data: {} };
    }
    case "ExposureChanged": {
      const args = a as { mandateId: Hex; openExposure: bigint };
      return { ...base, kind: "ExposureChanged", mandateId: args.mandateId, amount: str(args.openExposure), data: {} };
    }
  }
}
