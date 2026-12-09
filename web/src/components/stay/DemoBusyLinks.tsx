"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";

/**
 * When every demo deposit is in use (`demo_guest_low`), the checkout is not a dead end: the agent console still runs
 * and the film shows the whole flow (X1). The film link is web.videoUrl from config; empty = only the console link.
 */
export function DemoBusyLinks() {
  const { t, config } = useApp();
  const film = config.web.videoUrl;
  return (
    <p className="busy-links" data-testid="demo-busy-links">
      <Link className="link-btn" href="/agent" prefetch={false}>{t("stay.busy.agent")}</Link>
      {film && (
        <a className="link-btn" href={film} target="_blank" rel="noopener noreferrer">{t("stay.busy.film")}</a>
      )}
    </p>
  );
}
