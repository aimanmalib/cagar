"use client";

import { useEffect, useState } from "react";
import { callJson, isFailure, type RelayStatus } from "@/lib/api";

export type DemoStatus = NonNullable<RelayStatus["demo"]>;

/**
 * Whether the demo guest can cover one more hold, read once from GET /api/relay/status each time `when` turns true
 * (the checkout asks after a hold is confirmed, ADR 0054). Null until read, or when the server cannot say.
 */
export function useDemoStatus(when: boolean): DemoStatus | null {
  const [status, setStatus] = useState<DemoStatus | null>(null);
  useEffect(() => {
    if (!when) return setStatus(null);
    let stop = false;
    void callJson<RelayStatus>("/api/relay/status").then((res) => {
      if (!stop && !isFailure(res.body)) setStatus(res.body.demo ?? null);
    });
    return () => void (stop = true);
  }, [when]);
  return status;
}
