import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Address, Hex } from "viem";
import type { EventKind, EventRow } from "./events";

/**
 * SQLite store of indexed events (ADR 0009). Events are the only stored truth: hold and mandate state is read
 * from them with queries, so replacing a block range after a reorg cannot leave a derived table out of date.
 * The store is scoped to one chain + vault; opening it for another deployment starts it empty.
 */
export interface OpenHold {
  holdId: Hex;
  payer: Address;
  merchant: Address;
  amount: string;
  captured: string;
  expiresAt: number;
  mandateId: Hex | null;
}

export interface Counts {
  holds: number;
  open: number;
  captures: number;
  releasedOnExpiry: number;
  mandates: number;
  /** Highest block the indexer has read (null before the first poll). */
  indexedBlock: number | null;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  block_number INTEGER NOT NULL, log_index INTEGER NOT NULL, block_time INTEGER NOT NULL, tx_hash TEXT NOT NULL,
  kind TEXT NOT NULL, hold_id TEXT, mandate_id TEXT, account TEXT, merchant TEXT, amount TEXT, expires_at INTEGER,
  data TEXT NOT NULL, PRIMARY KEY (block_number, log_index)
);
CREATE INDEX IF NOT EXISTS events_hold ON events (hold_id, kind);
CREATE INDEX IF NOT EXISTS events_kind ON events (kind, expires_at);
`;

// A capture of everything left closes the hold without a Released event: its totalCaptured equals the amount held.
// Both are canonical decimal strings, so text equality is exact.
const FULLY_CAPTURED = `SELECT 1 FROM events c JOIN events h ON h.kind = 'HoldAuthorized' AND h.hold_id = c.hold_id
  WHERE c.kind = 'Captured' AND json_extract(c.data, '$.totalCaptured') = h.amount`;

const OPEN_HOLDS = `
SELECT a.hold_id AS holdId, a.account AS payer, a.merchant AS merchant, a.amount AS amount, a.expires_at AS expiresAt,
  a.mandate_id AS mandateId,
  (SELECT group_concat(c.amount) FROM events c WHERE c.kind = 'Captured' AND c.hold_id = a.hold_id) AS captures
FROM events a
WHERE a.kind = 'HoldAuthorized'
  AND NOT EXISTS (SELECT 1 FROM events r WHERE r.kind = 'Released' AND r.hold_id = a.hold_id)
  AND NOT EXISTS (${FULLY_CAPTURED} AND c.hold_id = a.hold_id)`;

type Row = Record<string, string | number | null>;

function toEvent(r: Row): EventRow {
  return {
    blockNumber: r.block_number as number,
    logIndex: r.log_index as number,
    blockTime: r.block_time as number,
    txHash: r.tx_hash as Hex,
    kind: r.kind as EventKind,
    holdId: r.hold_id as Hex | null,
    mandateId: r.mandate_id as Hex | null,
    account: r.account as Address | null,
    merchant: r.merchant as Address | null,
    amount: r.amount as string | null,
    expiresAt: r.expires_at as number | null,
    data: JSON.parse(r.data as string) as EventRow["data"],
  };
}

function toOpenHold(r: Row): OpenHold {
  const captured = String(r.captures ?? "").split(",").filter(Boolean).reduce((sum, v) => sum + BigInt(v), 0n);
  return {
    holdId: r.holdId as Hex,
    payer: r.payer as Address,
    merchant: r.merchant as Address,
    amount: r.amount as string,
    captured: captured.toString(),
    expiresAt: r.expiresAt as number,
    mandateId: r.mandateId as Hex | null,
  };
}

export function openStore(file: string, scope: string) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  const getMeta = db.prepare("SELECT value FROM meta WHERE key = ?");
  const setMeta = db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value");
  const meta = (key: string) => (getMeta.get(key) as { value: string } | undefined)?.value;
  if (meta("scope") !== scope) {
    db.exec("DELETE FROM events; DELETE FROM meta;");
    setMeta.run("scope", scope);
  }
  const deleteFrom = db.prepare("DELETE FROM events WHERE block_number >= ?");
  const insert = db.prepare(`INSERT INTO events (block_number, log_index, block_time, tx_hash, kind, hold_id, mandate_id, account,
    merchant, amount, expires_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  /** Replace every event from block `from` up with `rows`, and move the cursor to `to`, in one transaction. */
  function replaceFrom(from: number, to: number, rows: EventRow[]): void {
    db.exec("BEGIN IMMEDIATE");
    try {
      deleteFrom.run(from);
      for (const e of rows) {
        insert.run(e.blockNumber, e.logIndex, e.blockTime, e.txHash, e.kind, e.holdId, e.mandateId, e.account, e.merchant,
          e.amount, e.expiresAt, JSON.stringify(e.data));
      }
      setMeta.run("cursor", String(to));
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  function cursor(): number | null {
    const v = meta("cursor");
    return v === undefined ? null : Number(v);
  }

  const openStmt = db.prepare(`${OPEN_HOLDS} ORDER BY a.expires_at, a.hold_id`);
  const expiredStmt = db.prepare(`${OPEN_HOLDS} AND a.expires_at <= ? ORDER BY a.expires_at, a.hold_id`);
  const holdStmt = db.prepare("SELECT * FROM events WHERE hold_id = ? ORDER BY block_number, log_index");
  const recentStmt = db.prepare("SELECT * FROM events ORDER BY block_number DESC, log_index DESC LIMIT ?");
  const countStmt = db.prepare(`SELECT
    (SELECT count(*) FROM events WHERE kind = 'HoldAuthorized') AS holds,
    (SELECT count(*) FROM events WHERE kind = 'Released') AS released,
    (SELECT count(*) FROM (${FULLY_CAPTURED})) AS fullyCaptured,
    (SELECT count(*) FROM events WHERE kind = 'Captured') AS captures,
    (SELECT count(*) FROM events WHERE kind = 'Released' AND json_extract(data, '$.expired') = 1) AS expired,
    (SELECT count(*) FROM events WHERE kind = 'MandateRegistered') AS mandates`);

  return {
    replaceFrom,
    cursor,
    openHolds: (): OpenHold[] => (openStmt.all() as Row[]).map(toOpenHold),
    /** Open holds whose expiry is at or before `nowSeconds`. */
    expiredOpen: (nowSeconds: number): OpenHold[] => (expiredStmt.all(nowSeconds) as Row[]).map(toOpenHold),
    /** Every event of one hold, oldest first (receipt page). */
    holdEvents: (holdId: Hex): EventRow[] => (holdStmt.all(holdId.toLowerCase()) as Row[]).map(toEvent),
    /** Newest events first (activity feed). */
    recent: (limit: number): EventRow[] => (recentStmt.all(limit) as Row[]).map(toEvent),
    counts(): Counts {
      const c = countStmt.get() as Record<string, number>;
      return {
        holds: c.holds!,
        open: c.holds! - c.released! - c.fullyCaptured!,
        captures: c.captures!,
        releasedOnExpiry: c.expired!,
        mandates: c.mandates!,
        indexedBlock: cursor(),
      };
    },
    close: () => db.close(),
  };
}

export type Store = ReturnType<typeof openStore>;
