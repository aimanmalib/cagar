import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Hex } from "viem";
import type { Outcome, RunResult } from "./runner";

/**
 * Every agent run, stored for audit (PRD D9, ADR 0015): task, mode, transcript, transaction hashes and token use.
 * The row is written when the run starts, so the global daily cap counts runs in flight and survives a restart.
 * No visitor IP is stored. ":memory:" opens a throwaway store for tests.
 */
export interface RunRecord extends Omit<RunResult, "outcome"> {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  model: string;
  task: string;
  compromised: boolean;
  mandateId: Hex;
  outcome: Outcome | "running";
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, day TEXT NOT NULL, started_at TEXT NOT NULL, outcome TEXT NOT NULL, record TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_day ON runs (day);
CREATE INDEX IF NOT EXISTS runs_outcome ON runs (outcome, started_at);
`;

/** A run that finished without an error can be replayed when the caps are reached. */
const REPLAYABLE = `('booked', 'held', 'blocked', 'no_hold')`;

export function openRunStore(file: string) {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const put = db.prepare("INSERT OR REPLACE INTO runs (id, day, started_at, outcome, record) VALUES (?, ?, ?, ?, ?)");
  const parse = (row: unknown) => (row ? (JSON.parse((row as { record: string }).record) as RunRecord) : undefined);

  return {
    save(r: RunRecord): void {
      put.run(r.id, r.startedAt.slice(0, 10), r.startedAt, r.outcome, JSON.stringify(r));
    },
    /** Runs started on a UTC day (YYYY-MM-DD). */
    countDay(day: string): number {
      return (db.prepare("SELECT COUNT(*) AS n FROM runs WHERE day = ?").get(day) as { n: number }).n;
    },
    get(id: string): RunRecord | undefined {
      return parse(db.prepare("SELECT record FROM runs WHERE id = ?").get(id));
    },
    lastReplayable(): RunRecord | undefined {
      return parse(db.prepare(`SELECT record FROM runs WHERE outcome IN ${REPLAYABLE} ORDER BY started_at DESC, rowid DESC LIMIT 1`).get());
    },
    recent(limit: number): RunRecord[] {
      return db.prepare("SELECT record FROM runs ORDER BY started_at DESC, rowid DESC LIMIT ?").all(limit).map((x) => parse(x)!);
    },
    close(): void {
      db.close();
    },
  };
}

export type RunStore = ReturnType<typeof openRunStore>;
