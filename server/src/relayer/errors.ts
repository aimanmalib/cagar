import { BaseError, ContractFunctionRevertedError } from "viem";

/** A refusal the caller should see: HTTP status, stable machine code, plain-English message. */
export class RelayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly revert?: string,
    /** Extra fields for the response body (e.g. `retryAt` on `demo_guest_low`). */
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "RelayError";
  }
}

export const bad = (message: string) => new RelayError(400, "bad_request", message);

/** The contract error name (e.g. `HoldExists`) inside a viem simulation/send error, if there is one. */
export function revertName(e: unknown): string | undefined {
  if (!(e instanceof BaseError)) return undefined;
  const reverted = e.walk((err) => err instanceof ContractFunctionRevertedError);
  if (reverted instanceof ContractFunctionRevertedError) return reverted.data?.errorName ?? reverted.reason ?? "revert";
  return undefined;
}

export function isOutOfGas(e: unknown): boolean {
  return e instanceof Error && /insufficient funds/i.test(`${e.message} ${String(e.cause ?? "")}`);
}
