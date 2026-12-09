"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { callJson, isFailure, postJson, type ApiFailure, type MandateView } from "@/lib/api";
import { waitForTx } from "@/lib/tx";

/**
 * The console's mandate (ADR 0016). The id of the mandate this browser created is kept in localStorage, so a reload
 * keeps it; its terms, exposure and revoked flag are always read again from the chain through the API.
 * Create and Revoke each send one transaction (relayed create; the demo owner's own revoke) and wait for its block.
 * `act` resolves to the new mandate's id once a create is in a block (so the console can run a task right after it,
 * V3), and to null otherwise.
 */
export type MandateAction = "create" | "revoke";
export type MandatePhase =
  | { step: "idle" }
  | { step: "sending"; action: MandateAction }
  | { step: "submitted"; action: MandateAction; hash: `0x${string}` }
  | { step: "confirmed"; action: MandateAction; hash: `0x${string}`; block: number }
  | { step: "failed"; action: MandateAction; failure: Pick<ApiFailure, "error" | "revert">; hash?: `0x${string}` };

const STORE = "cagar-mandate";
type Sent = { ok: true; hash: `0x${string}`; mandateId: `0x${string}` };

export function useMandate(txPollSeconds: number) {
  const [id, setId] = useState<`0x${string}` | null>(null);
  const [view, setView] = useState<MandateView | null>(null);
  const [gone, setGone] = useState(false);
  const [phase, setPhase] = useState<MandatePhase>({ step: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const saved = window.localStorage.getItem(STORE);
    if (saved && /^0x[0-9a-f]{64}$/.test(saved)) setId(saved as `0x${string}`);
    return () => void (alive.current = false);
  }, []);

  // refresh reads the id through a ref: a run started right after a one-click create (V3) finishes with the refresh
  // of the render before the mandate existed, and must still read the new mandate.
  const idRef = useRef(id);
  idRef.current = id;
  const refresh = useCallback(async () => {
    const id = idRef.current;
    if (!id) return;
    const res = await callJson<MandateView>(`/api/agent/mandate/${id}`);
    if (!alive.current) return;
    if (res.status === 404) {
      window.localStorage.removeItem(STORE);
      setId(null);
      setView(null);
      setGone(true);
      return;
    }
    if (!isFailure(res.body)) setView(res.body);
  }, []);
  useEffect(() => void refresh(), [id, refresh]);

  const act = useCallback(
    async (action: MandateAction): Promise<`0x${string}` | null> => {
      if (action === "revoke" && !id) return null;
      setPhase({ step: "sending", action });
      const url = action === "create" ? "/api/agent/mandate" : `/api/agent/mandate/${id}/revoke`;
      const res = await postJson<Sent>(url, {});
      if (!alive.current) return null;
      if (isFailure(res.body)) {
        setPhase({ step: "failed", action, failure: res.body });
        return null;
      }
      const { hash, mandateId } = res.body;
      setPhase({ step: "submitted", action, hash });
      const mined = await waitForTx(hash, txPollSeconds, () => alive.current);
      if (!mined) return null;
      if (mined.status === "reverted") {
        setPhase({ step: "failed", action, failure: { error: "tx_reverted_host" }, hash });
        return null;
      }
      if (action === "create") {
        window.localStorage.setItem(STORE, mandateId);
        setGone(false);
        setView(null);
        setId(mandateId);
      } else {
        await refresh();
      }
      setPhase({ step: "confirmed", action, hash, block: mined.block });
      return action === "create" ? mandateId : null;
    },
    [id, refresh, txPollSeconds],
  );

  const busy = phase.step === "sending" || phase.step === "submitted";
  return { id, view, gone, phase, busy, act, refresh };
}
