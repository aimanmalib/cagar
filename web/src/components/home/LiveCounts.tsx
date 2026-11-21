"use client";

import type { Counts } from "@cagar/server";
import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";
import { usePoll } from "@/lib/usePoll";

const ROWS: { key: keyof Omit<Counts, "indexedBlock">; label: MessageKey }[] = [
  { key: "holds", label: "home.counts.holds" },
  { key: "open", label: "home.counts.open" },
  { key: "captures", label: "home.counts.captures" },
  { key: "releasedOnExpiry", label: "home.counts.releasedOnExpiry" },
  { key: "mandates", label: "home.counts.mandates" },
];

/** Live counts from the indexer (GET /api/activity), refreshed every web.activityPollSeconds. */
export function LiveCounts() {
  const { t, config } = useApp();
  const { data, failed, loading } = usePoll<{ counts: Counts }>("/api/activity", config.web.activityPollSeconds);
  const counts = data?.counts;
  const note = counts
    ? counts.indexedBlock === null
      ? t("home.counts.loading")
      : t("home.counts.indexed", { block: counts.indexedBlock.toLocaleString("en-US") })
    : loading
      ? t("home.counts.loading")
      : failed
        ? t("home.counts.off")
        : "";
  return (
    <section aria-labelledby="counts-title" className="counts">
      <h2 id="counts-title" className="section-title">
        {t("home.counts.title")}
      </h2>
      <dl aria-live="polite">
        {ROWS.map((r) => (
          <div key={r.key} className={`count count-${r.key}`}>
            <dt>{t(r.label)}</dt>
            <dd className="amount">{counts ? counts[r.key] : "–"}</dd>
          </div>
        ))}
      </dl>
      <p className="counts-note">{note}</p>
    </section>
  );
}
