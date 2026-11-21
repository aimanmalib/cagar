import type { Hex } from "viem";
import type { RelayResponse } from "../relayer/relayer";
import type { Store } from "../indexer/store";

/** Revert names that mean "nothing to do" for a hold the index still shows open (the index lags the chain). */
const SETTLED = new Set(["HoldClosed", "HoldNotExpired"]);

export interface KeeperRound {
  /** Holds sent (or replayed) to releaseExpired this round. */
  released: Array<{ holdId: Hex; hash: string; replayed: boolean }>;
  skipped: Array<{ holdId: Hex; reason: string }>;
  failed: Array<{ holdId: Hex; reason: string }>;
}

/**
 * Keeper (PRD D11, ADR 0009): every round, each open hold the index shows past its expiry goes to the relayer's
 * releaseExpired. Repeats are safe: the relayer replays a release it already sent, and the contract refuses a second
 * one by name. A round fails when any release fails for another reason; `alertAfterFailures` failed rounds in a row
 * send one alert, and a good round resets the count.
 */
export function createKeeper(o: {
  store: Store;
  release: (holdId: Hex) => Promise<RelayResponse>;
  /** Chain time in seconds (the latest block), so a local chain with moved time behaves like the real one. */
  chainTime: () => Promise<number>;
  alertAfterFailures: number;
  alert: (message: string) => Promise<void>;
  log?: (line: string) => void;
}) {
  const log = o.log ?? ((line: string) => console.log(`[keeper] ${line}`));
  let streak = 0;

  async function releaseOne(holdId: Hex, round: KeeperRound): Promise<void> {
    try {
      const res = await o.release(holdId);
      const b = res.body;
      if (res.status === 200) round.released.push({ holdId, hash: String(b.hash), replayed: b.replayed === true });
      else if ((res.status === 422 && SETTLED.has(String(b.revert))) || b.error === "in_flight") {
        round.skipped.push({ holdId, reason: String(b.revert ?? b.error) });
      } else round.failed.push({ holdId, reason: `${res.status} ${String(b.error)}${b.revert ? ` ${String(b.revert)}` : ""}` });
    } catch (e) {
      round.failed.push({ holdId, reason: e instanceof Error ? e.message.split("\n")[0]! : String(e) });
    }
  }

  async function run(): Promise<KeeperRound> {
    const round: KeeperRound = { released: [], skipped: [], failed: [] };
    let error: string | undefined;
    try {
      for (const hold of o.store.expiredOpen(await o.chainTime())) await releaseOne(hold.holdId, round);
    } catch (e) {
      error = e instanceof Error ? e.message.split("\n")[0] : String(e);
    }
    for (const r of round.released) log(`released ${r.holdId} ${r.hash}${r.replayed ? " (replayed)" : ""}`);
    const problems = [...round.failed.map((f) => `${f.holdId}: ${f.reason}`), ...(error ? [error] : [])];
    await record(problems);
    return round;
  }

  /** Count failed rounds in a row; alert once when the count reaches the threshold. */
  async function record(problems: string[]): Promise<void> {
    if (problems.length === 0) {
      if (streak >= o.alertAfterFailures) log("recovered");
      streak = 0;
      return;
    }
    streak += 1;
    log(`round failed (${streak} in a row): ${problems.join("; ")}`);
    if (streak === o.alertAfterFailures) {
      await o
        .alert(`Cagar keeper: ${streak} rounds in a row could not release expired holds. Last error: ${problems[0]}`)
        .catch((e: unknown) => log(`alert failed: ${e instanceof Error ? e.message : String(e)}`));
    }
  }

  return { run, failuresInARow: () => streak };
}

export type Keeper = ReturnType<typeof createKeeper>;
