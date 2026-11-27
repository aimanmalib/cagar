"use client";

import type { Counts } from "@cagar/server";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import { usePoll } from "@/lib/usePoll";

/** The four states of a live data slot. The names are the entry kit's (data-status), so its checks read this page too. */
export type LiveStatus = "muat" | "ada" | "kosong" | "ralat";
const FORCEABLE: LiveStatus[] = ["muat", "kosong", "ralat"];

/**
 * The indexer's counts for the home page (GET /api/activity every web.activityPollSeconds), polled once for the hero
 * line and the Live section. `?keadaan=muat|kosong|ralat` forces a state, so each one can be seen and tested.
 */
export function useLiveCounts(): { status: LiveStatus; counts: Counts | null } {
  const { config } = useApp();
  const { data, failed, loading } = usePoll<{ counts: Counts }>("/api/activity", config.web.activityPollSeconds);
  const [forced, setForced] = useState<LiveStatus | null>(null);
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("keadaan") as LiveStatus | null;
    if (v && FORCEABLE.includes(v)) setForced(v);
  }, []);
  const counts = data?.counts ?? null;
  if (forced) return { status: forced, counts: forced === "ralat" || forced === "muat" ? null : counts };
  if (counts && counts.indexedBlock !== null) return { status: counts.holds > 0 ? "ada" : "kosong", counts };
  if (failed && !loading) return { status: "ralat", counts: null };
  return { status: "muat", counts: null };
}
