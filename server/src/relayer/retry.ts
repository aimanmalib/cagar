/**
 * Retry with exponential backoff for failures that may pass on their own (RPC timeouts, dropped
 * connections, a stale nonce). Contract reverts and bad input are never retried: they would fail again
 * and each attempt could cost gas.
 */
export interface RetryPolicy {
  attempts: number;
  baseMs: number;
  maxMs: number;
}

export type Sleep = (ms: number) => Promise<void>;
export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const TRANSIENT = [
  /timed? ?out/i,
  /fetch failed/i,
  /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up/i,
  /HTTP request failed/i,
  /status: (429|5\d\d)/i,
  /nonce too low|nonce has already been used|replacement transaction underpriced|already known/i,
];

/** Looks only at the message chain, so it works for viem errors and plain errors alike. */
export function isTransient(e: unknown): boolean {
  for (let err: unknown = e, depth = 0; err && depth < 8; depth++) {
    const message = err instanceof Error ? `${err.name} ${err.message}` : String(err);
    if (/revert/i.test(message)) return false;
    if (TRANSIENT.some((re) => re.test(message))) return true;
    err = err instanceof Error ? err.cause : undefined;
  }
  return false;
}

export function backoffMs(policy: RetryPolicy, attempt: number): number {
  return Math.min(policy.maxMs, policy.baseMs * 2 ** attempt);
}

/** Run `fn`; on a transient failure call `onRetry` (e.g. resync the nonce), wait, and try again. */
export async function withRetry<T>(
  policy: RetryPolicy,
  fn: (attempt: number) => Promise<T>,
  sleep: Sleep = realSleep,
  onRetry: (e: unknown) => void | Promise<void> = () => {},
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      if (attempt + 1 >= policy.attempts || !isTransient(e)) throw e;
      await onRetry(e);
      await sleep(backoffMs(policy, attempt));
    }
  }
}
