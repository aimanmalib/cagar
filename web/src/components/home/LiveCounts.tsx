"use client";

import type { Counts } from "@cagar/server";
import Link from "next/link";
import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";
import type { LiveStatus } from "./useLiveCounts";

const ROWS: { key: keyof Omit<Counts, "indexedBlock">; label: MessageKey }[] = [
  { key: "holds", label: "home.counts.holds" },
  { key: "open", label: "home.counts.open" },
  { key: "captures", label: "home.counts.captures" },
  { key: "releasedOnExpiry", label: "home.counts.releasedOnExpiry" },
  { key: "mandates", label: "home.counts.mandates" },
];

/**
 * The Live section: the indexer's counts (useLiveCounts), in one of four states. Loading keeps the rows with a dash,
 * empty invites the first hold, an error says the counts come back on the next refresh, and data shows the numbers
 * with the block they were read up to. data-hidup/data-status follow the entry kit's live-slot markup.
 */
export function LiveCounts({ status, counts }: { status: LiveStatus; counts: Counts | null }) {
  const { t, config } = useApp();
  const note =
    status === "ada" && counts?.indexedBlock != null
      ? t("home.counts.indexed", { block: counts.indexedBlock.toLocaleString("en-US") })
      : status === "ralat"
        ? t("home.live.error")
        : status === "kosong"
          ? t("home.live.empty")
          : t("home.counts.loading");
  return (
    <section aria-labelledby="counts-title" className="band live" data-hidup="activity" data-status={status} data-testid="live">
      <div className="band-head">
        <h2 id="counts-title">{t("home.counts.title")}</h2>
        <p className={`live-note live-note-${status}`} aria-live="polite">
          <span className="pulse" aria-hidden="true" />
          {note}
        </p>
        {status === "kosong" && (
          <Link className="btn btn-line" href={`/stay/${encodeURIComponent(config.web.judgeListing)}`} prefetch={false}>
            {t("home.hero.start")}
          </Link>
        )}
      </div>
      <dl className="tally">
        {ROWS.map((r) => (
          <div key={r.key} className={`tally-row tally-${r.key}`}>
            <dt>{t(r.label)}</dt>
            <dd className="amount">{counts && status !== "ralat" ? counts[r.key] : "–"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
