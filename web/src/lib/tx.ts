import { callJson, isFailure, type TxState } from "./api";

/**
 * Ask /api/tx/<hash> every `seconds` until the transaction is mined. Resolves to its status and block, or null when
 * `alive()` turns false first (the component went away).
 */
export async function waitForTx(hash: string, seconds: number, alive: () => boolean): Promise<{ status: "success" | "reverted"; block: number } | null> {
  while (alive()) {
    const tx = await callJson<TxState>(`/api/tx/${hash}`);
    if (!isFailure(tx.body) && tx.body.status !== "pending") return { status: tx.body.status, block: tx.body.blockNumber ?? 0 };
    await new Promise((r) => setTimeout(r, seconds * 1000));
  }
  return null;
}
