import type { Clock } from "./limits";

/**
 * Idempotency by key (`holdId` for holds, `mandateId` for mandates; PRD D6).
 * - While a key is being submitted, a second request for it is refused instead of sending twice.
 * - Once sent, the same key returns the first transaction hash for `replayMs`, so a client that retries
 *   after a dropped response gets the same answer instead of an error.
 */
export interface Sent {
  hash: `0x${string}`;
  at: number;
}

export type Claim = { kind: "claimed" } | { kind: "busy" } | { kind: "done"; sent: Sent };

export class IdempotencyStore {
  private readonly inFlight = new Map<string, number>();
  private readonly done = new Map<string, Sent>();

  constructor(
    private readonly inFlightMs: number,
    private readonly replayMs: number,
    private readonly now: Clock,
  ) {}

  claim(key: string): Claim {
    this.expire();
    const sent = this.done.get(key);
    if (sent) return { kind: "done", sent };
    if (this.inFlight.has(key)) return { kind: "busy" };
    this.inFlight.set(key, this.now());
    return { kind: "claimed" };
  }

  /** The transaction for a claimed key was accepted by the node. */
  complete(key: string, hash: `0x${string}`): void {
    this.inFlight.delete(key);
    this.done.set(key, { hash, at: this.now() });
  }

  /** Nothing was sent for a claimed key; it may be tried again. */
  release(key: string): void {
    this.inFlight.delete(key);
  }

  private expire(): void {
    const now = this.now();
    for (const [k, t] of this.inFlight) if (now - t > this.inFlightMs) this.inFlight.delete(k);
    for (const [k, s] of this.done) if (now - s.at > this.replayMs) this.done.delete(k);
  }
}
