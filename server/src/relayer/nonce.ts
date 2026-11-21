/**
 * Hands out the relayer's nonces one transaction at a time.
 *
 * Every send runs inside `withNonce`, one after another: the nonce is read from the node once ("pending"
 * count), then counted up locally. If a send fails for any reason the local count is dropped and read again
 * on the next send, so a rejected transaction never leaves a gap that would stall every later one.
 */
export class NonceManager {
  private next: number | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly pendingCount: () => Promise<number>) {}

  withNonce<T>(send: (nonce: number) => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      if (this.next === undefined) this.next = await this.pendingCount();
      const nonce = this.next;
      try {
        const result = await send(nonce);
        this.next = nonce + 1;
        return result;
      } catch (e) {
        this.next = undefined;
        throw e;
      }
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** Forget the local count (e.g. after "nonce too low"); the next send reads it from the node. */
  reset(): void {
    this.next = undefined;
  }
}
