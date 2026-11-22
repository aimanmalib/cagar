"use client";

import type { Status } from "@cagar/server";
import { useApp } from "@/lib/app-context";
import { bannerFor } from "@/lib/banner";
import { usePoll } from "@/lib/usePoll";

/**
 * Shown under the header when the app's API or the Aevum RPC is unreachable, or the indexer trails the chain
 * (ADR 0011). Says nothing while things work, and nothing when the server has no network (nothing to warn about).
 */
export function StatusBanner() {
  const { t, config } = useApp();
  const seconds = config.web.statusPollSeconds;
  const { data, failed } = usePoll<Status>("/api/status", seconds);
  if (!config.network) return null;
  const banner = bannerFor(data, failed, seconds);
  if (!banner) return null;
  return (
    <div className={`banner banner-${banner.tone}`} role="status" data-testid="status-banner">
      <div className="shell">{t(banner.key, banner.vars)}</div>
    </div>
  );
}
