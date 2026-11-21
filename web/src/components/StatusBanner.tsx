"use client";

import type { Status } from "@cagar/server";
import { useApp } from "@/lib/app-context";
import { usePoll } from "@/lib/usePoll";

/**
 * Shown under the header when the Aevum RPC is down or the indexer trails the chain (ADR 0011).
 * Says nothing while things work, and nothing when the server has no network (nothing to warn about).
 */
export function StatusBanner() {
  const { t, config } = useApp();
  const seconds = config.web.statusPollSeconds;
  const { data } = usePoll<Status>("/api/status", seconds);
  if (!config.network || !data) return null;
  let text: string | null = null;
  if (data.rpc === "down") text = t("banner.rpcDown", { seconds });
  else if (data.indexer === "behind" && data.head !== null && data.indexedBlock !== null)
    text = t("banner.indexerBehind", { blocks: data.head - data.indexedBlock });
  if (!text) return null;
  return (
    <div className={`banner ${data.rpc === "down" ? "banner-bad" : "banner-warn"}`} role="status">
      <div className="shell">{text}</div>
    </div>
  );
}
