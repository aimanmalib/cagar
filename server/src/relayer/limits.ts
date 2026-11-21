/**
 * In-memory rate limits for the relayer. One `next start` process serves the demo (ADR 0008), so memory
 * is the store; several instances would each keep their own counts and need a shared store instead.
 * Time comes from `now()` (milliseconds) so tests can move the clock.
 */
export type Clock = () => number;

/** At most `max` events per key in any sliding `windowMs`. */
export class SlidingWindow {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: Clock,
    private readonly maxKeys = 10_000,
  ) {}

  /** Would one more event for `key` stay within the limit? Does not count it. */
  allows(key: string): boolean {
    return this.recent(key).length < this.max;
  }

  /** Count one event. Returns false (and counts nothing) when the key is already at the limit. */
  take(key: string): boolean {
    const recent = this.recent(key);
    if (recent.length >= this.max) return false;
    recent.push(this.now());
    this.hits.set(key, recent);
    if (this.hits.size > this.maxKeys) this.prune();
    return true;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    return (this.hits.get(key) ?? []).filter((t) => t > cutoff);
  }

  private prune(): void {
    const cutoff = this.now() - this.windowMs;
    for (const [k, times] of this.hits) if (times.every((t) => t <= cutoff)) this.hits.delete(k);
  }
}

/** Transactions sent per UTC day, across every caller. */
export class DailyCounter {
  private day = "";
  private count = 0;

  constructor(
    private readonly limit: number,
    private readonly now: Clock,
  ) {}

  private roll(): void {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
    }
  }

  reached(): boolean {
    this.roll();
    return this.count >= this.limit;
  }

  add(): void {
    this.roll();
    this.count++;
  }

  get sent(): number {
    this.roll();
    return this.count;
  }
}
