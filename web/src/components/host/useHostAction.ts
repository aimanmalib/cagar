"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { callJson, isFailure, postJson, type ApiFailure, type TxState } from "@/lib/api";

/**
 * One host action at a time across the board (ADR 0013): POST /api/host/<merchant>/<capture|release>, then ask
 * /api/tx/<hash> every web.txPollSeconds until it is mined. The board shows the outcome above the list, because a
 * released hold leaves the list as soon as the indexer sees it.
 */
export type HostAction = "capture" | "release";
export type ActionPhase =
  | { step: "idle" }
  | { step: "sending"; holdId: `0x${string}`; action: HostAction }
  | { step: "submitted"; holdId: `0x${string}`; action: HostAction; hash: `0x${string}` }
  | { step: "confirmed"; holdId: `0x${string}`; action: HostAction; hash: `0x${string}`; block: number }
  | { step: "failed"; holdId: `0x${string}`; action: HostAction; failure: Pick<ApiFailure, "error" | "revert">; hash?: `0x${string}` };

export function useHostAction(merchantId: string, txPollSeconds: number) {
  const [phase, setPhase] = useState<ActionPhase>({ step: "idle" });
  const alive = useRef(true);
  useEffect(() => () => void (alive.current = false), []);
  const set = useCallback((p: ActionPhase) => alive.current && setPhase(p), []);

  const run = useCallback(
    async (action: HostAction, holdId: `0x${string}`, items: string[] = []) => {
      set({ step: "sending", holdId, action });
      const body = action === "capture" ? { holdId, items } : { holdId };
      const res = await postJson<{ ok: true; hash: `0x${string}` }>(`/api/host/${encodeURIComponent(merchantId)}/${action}`, body);
      if (isFailure(res.body)) return set({ step: "failed", holdId, action, failure: res.body });
      set({ step: "submitted", holdId, action, hash: res.body.hash });
    },
    [merchantId, set],
  );

  const submitted = phase.step === "submitted" ? phase : null;
  useEffect(() => {
    if (!submitted) return;
    let stop = false;
    const tick = async () => {
      const tx = await callJson<TxState>(`/api/tx/${submitted.hash}`);
      if (stop || isFailure(tx.body) || tx.body.status === "pending") return;
      stop = true;
      if (tx.body.status === "reverted") return set({ ...submitted, step: "failed", failure: { error: "tx_reverted_host" } });
      set({ ...submitted, step: "confirmed", block: tx.body.blockNumber ?? 0 });
    };
    void tick();
    const id = setInterval(() => void tick(), txPollSeconds * 1000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [submitted, txPollSeconds, set]);

  const busy = phase.step === "sending" || phase.step === "submitted";
  return { phase, run, busy };
}
