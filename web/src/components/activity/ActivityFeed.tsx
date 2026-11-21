"use client";

import Link from "next/link";
import { txUrl, type ActivityEvent } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { formatUnits, short } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { usePoll } from "@/lib/usePoll";

type Tone = "held" | "charged" | "returned" | "mandate";
const TONE: Record<ActivityEvent["kind"], Tone> = {
  HoldAuthorized: "held", Captured: "charged", Released: "returned", MandateRegistered: "mandate", MandateRevokedBy: "mandate", ExposureChanged: "mandate",
};

function kindKey(e: ActivityEvent): MessageKey {
  if (e.kind === "Released" && e.data.expired) return "activity.kind.ReleasedExpired";
  return `activity.kind.${e.kind}`;
}

/** `/activity`: the newest indexed contract events (GET /api/activity), refreshed every web.activityPollSeconds. */
export function ActivityFeed() {
  const { t, lang, config } = useApp();
  const { data, failed, loading } = usePoll<{ events: ActivityEvent[] }>("/api/activity", config.web.activityPollSeconds);
  const events = data?.events ?? null;
  const names = new Map(config.merchants.map((m) => [m.id, m.displayName] as const));
  const when = (s: number) =>
    new Date(s * 1000).toLocaleString(lang === "ms" ? "ms-MY" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

  return (
    <main className="shell stay activity">
      <header className="stay-head">
        <p className="kicker">{t("activity.eyebrow")}</p>
        <h1>{t("activity.title")}</h1>
        <p className="lede">{t("activity.lede")}</p>
      </header>
      {events === null && (
        <p className={failed ? "note-bad" : "muted"} role="status">{failed && !loading ? t("errors.code.unavailable") : t("activity.loading")}</p>
      )}
      {events?.length === 0 && <p className="card" data-testid="activity-empty">{t("activity.empty")}</p>}
      {events && events.length > 0 && (
        <section className="card" aria-label={t("activity.eyebrow")}>
          <p className="muted">{t("activity.shown", { n: events.length })}</p>
          <ol className="feed" data-testid="activity-feed">
            {events.map((e) => {
              const url = txUrl(config.network?.explorer, e.txHash);
              const amount = e.amount && e.kind !== "MandateRegistered" && e.kind !== "MandateRevokedBy" ? formatUnits(e.amount, config.token.decimals) : null;
              return (
                <li key={`${e.blockNumber}-${e.logIndex}`} className={`ev ev-${TONE[e.kind]}`} data-testid={`act-${e.kind}`}>
                  <div className="ev-top">
                    <span className="ev-name">
                      {t(kindKey(e))}
                      {e.merchantId && names.has(e.merchantId) && <span className="feed-who"> · {names.get(e.merchantId)}</span>}
                    </span>
                    {amount && <span className="amount">{amount} <small>{config.token.symbol}</small></span>}
                  </div>
                  <p className="ev-meta muted">
                    {when(e.blockTime)} · {t("receipt.block", { n: e.blockNumber })} · {t("receipt.tx")}{" "}
                    {url ? <a href={url} target="_blank" rel="noreferrer" className="hex">{short(e.txHash, 6)}</a> : <code className="hex" title={e.txHash}>{short(e.txHash, 6)}</code>}
                    {e.holdId && (
                      <>
                        {" · "}
                        <Link href={`/r/${e.holdId}`} prefetch={false}>{t("activity.receipt")}</Link>
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </main>
  );
}
