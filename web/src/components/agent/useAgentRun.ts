"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isFailure, postJson, type AgentRunAnswer, type ApiFailure } from "@/lib/api";

/** One agent run at a time from this page: POST /api/agent/run and keep the answer (a run or a replay). */
export type RunState =
  | { step: "idle" }
  | { step: "running"; task: string; compromised: boolean }
  | { step: "done"; answer: AgentRunAnswer }
  | { step: "failed"; failure: Pick<ApiFailure, "error" | "revert"> };

export function useAgentRun(onFinished: () => void) {
  const [state, setState] = useState<RunState>({ step: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const run = useCallback(
    async (task: string, mandateId: `0x${string}`, compromised: boolean, preset?: string) => {
      setState({ step: "running", task, compromised });
      const res = await postJson<AgentRunAnswer>("/api/agent/run", { task, mandateId, compromised, ...(preset ? { preset } : {}) });
      if (!alive.current) return;
      setState(isFailure(res.body) ? { step: "failed", failure: res.body } : { step: "done", answer: res.body });
      onFinished();
    },
    [onFinished],
  );

  return { state, run, busy: state.step === "running" };
}
