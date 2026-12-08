"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AuthorizeBody } from "@cagar/sdk";
import { callJson, isFailure, postJson, type ApiFailure, type HoldState, type RelayOk, type TxState } from "@/lib/api";

/**
 * The checkout's state machine (ADR 0012): Signed → Submitted → Confirmed. "Use demo guest" asks the server to sign
 * and send in one call; "Use my wallet" signs in the browser, then sends the body to the relayer. Either way the
 * page then asks /api/tx/<hash> every web.txPollSeconds until the transaction is mined.
 */
export type Phase =
  | { step: "idle" }
  | { step: "signing" }
  | { step: "sending"; holdId: `0x${string}` }
  | { step: "submitted"; holdId: `0x${string}`; hash: `0x${string}` }
  | { step: "confirmed"; holdId: `0x${string}`; hash: `0x${string}`; block: number; expiresAt: number | null }
  | { step: "failed"; failure: Pick<ApiFailure, "error" | "revert" | "retryAt" | "retrySeconds">; reached: 0 | 1 | 2; hash?: `0x${string}` };

/** How many timeline steps are done: 0 none, 1 signed, 2 submitted, 3 confirmed. */
export function stepsDone(p: Phase): number {
  switch (p.step) {
    case "sending":
      return 1;
    case "submitted":
      return 2;
    case "confirmed":
      return 3;
    case "failed":
      return p.reached;
    default:
      return 0;
  }
}

export function useHoldFlow(txPollSeconds: number) {
  const [phase, setPhase] = useState<Phase>({ step: "idle" });
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  const set = useCallback((p: Phase) => alive.current && setPhase(p), []);

  const relayed = useCallback(
    (res: { body: RelayOk | ApiFailure }, reached: 0 | 1) => {
      if (isFailure(res.body)) return set({ step: "failed", failure: res.body, reached });
      set({ step: "submitted", holdId: res.body.holdId, hash: res.body.hash });
    },
    [set],
  );

  const startDemo = useCallback(
    async (merchantId: string) => {
      set({ step: "signing" });
      relayed(await postJson<RelayOk>("/api/relay/demo-authorize", { merchantId }), 0);
    },
    [set, relayed],
  );

  const startWallet = useCallback(
    async (sign: () => Promise<{ holdId: `0x${string}`; body: AuthorizeBody }>, onError: (e: unknown) => Pick<ApiFailure, "error">) => {
      set({ step: "signing" });
      let signed;
      try {
        signed = await sign();
      } catch (e) {
        return set({ step: "failed", failure: onError(e), reached: 0 });
      }
      set({ step: "sending", holdId: signed.holdId });
      relayed(await postJson<RelayOk>("/api/relay/authorize", signed.body), 1);
    },
    [set, relayed],
  );

  // Submitted → ask until mined, then read the expiry the contract stored.
  const submitted = phase.step === "submitted" ? phase : null;
  useEffect(() => {
    if (!submitted) return;
    let stop = false;
    const tick = async () => {
      const tx = await callJson<TxState>(`/api/tx/${submitted.hash}`);
      if (stop || isFailure(tx.body) || tx.body.status === "pending") return;
      if (tx.body.status === "reverted") return set({ step: "failed", failure: { error: "tx_reverted" }, reached: 2, hash: submitted.hash });
      stop = true;
      const hold = await callJson<HoldState>(`/api/holds/${submitted.holdId}/state`);
      const expiresAt = isFailure(hold.body) ? null : hold.body.expiresAt;
      set({ step: "confirmed", holdId: submitted.holdId, hash: submitted.hash, block: tx.body.blockNumber ?? 0, expiresAt });
    };
    void tick();
    const id = setInterval(() => void tick(), txPollSeconds * 1000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [submitted, txPollSeconds, set]);

  return { phase, startDemo, startWallet, reset: () => set({ step: "idle" }) };
}
