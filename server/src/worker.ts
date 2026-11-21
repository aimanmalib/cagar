import type { Indexer } from "./indexer/indexer";
import type { Keeper } from "./keeper/keeper";

/**
 * Runs the indexer every pollMs and the keeper every keeperMs in one process (ADR 0009). Each loop schedules its
 * next run only after the current one ends, so runs never overlap. The keeper starts after the first indexer poll
 * that reached the chain head, so it never acts on a half-built index.
 */
export function createWorker(o: {
  indexer: Indexer;
  keeper: Keeper;
  pollMs: number;
  keeperMs: number;
  log?: (line: string) => void;
}) {
  const log = o.log ?? ((line: string) => console.log(`[indexer] ${line}`));
  const timers = new Set<NodeJS.Timeout>();
  let running = false;
  let caughtUp = false;
  let pollFailures = 0;
  let lastIndexed: number | null = null;

  const later = (ms: number, fn: () => Promise<void>) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (running) void fn();
    }, ms);
    timers.add(t);
  };

  async function pollLoop(): Promise<void> {
    try {
      const r = await o.indexer.poll();
      // Every poll re-reads the rescan window, so only a moved cursor is news.
      if (r.indexed !== lastIndexed && r.events > 0) log(`indexed to block ${r.indexed} (${r.events} events in the window read)`);
      lastIndexed = r.indexed;
      if (pollFailures > 0) log(`poll recovered after ${pollFailures} failure(s)`);
      pollFailures = 0;
      if (!caughtUp && r.indexed !== null && r.ranges.length > 0) {
        caughtUp = true;
        later(0, keeperLoop);
      }
    } catch (e) {
      pollFailures += 1;
      log(`poll failed (${pollFailures} in a row): ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
    }
    later(o.pollMs, pollLoop);
  }

  async function keeperLoop(): Promise<void> {
    await o.keeper.run().catch((e: unknown) => log(`keeper crashed: ${e instanceof Error ? e.message : String(e)}`));
    later(o.keeperMs, keeperLoop);
  }

  return {
    start(): void {
      if (running) return;
      running = true;
      later(0, pollLoop);
    },
    stop(): void {
      running = false;
      for (const t of timers) clearTimeout(t);
      timers.clear();
    },
    isRunning: () => running,
  };
}

export type Worker = ReturnType<typeof createWorker>;
