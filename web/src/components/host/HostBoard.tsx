"use client";

import Link from "next/link";
import { isFailure, type ApiFailure, type HostHold } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { usePoll } from "@/lib/usePoll";
import { ActionNotice } from "./ActionNotice";
import { HoldCard } from "./HoldCard";
import { useHostAction } from "./useHostAction";

/**
 * `/host`: the host board of one demo merchant (PRD D12, ADR 0013). Open holds come from the indexer every
 * web.hostPollSeconds; Charge and Release are signed on the server with that merchant's capture key.
 */
export function HostBoard({ merchantId }: { merchantId: string }) {
  const { t, config } = useApp();
  const demo = config.merchants.filter((m) => m.demo);
  const m = demo.find((x) => x.id === merchantId)!;
  const list = usePoll<{ ok: true; holds: HostHold[] } | ApiFailure>(`/api/host/${encodeURIComponent(merchantId)}/holds`, config.web.hostPollSeconds);
  const holds = list.data && !isFailure(list.data) ? list.data.holds : null;
  const { phase, run, busy } = useHostAction(merchantId, config.web.txPollSeconds);
  const deployed = Boolean(config.network?.contracts);

  return (
    <main className="shell stay host">
      <header className="stay-head">
        <p className="kicker">{t("host.eyebrow")}</p>
        <h1>{t("host.title")}</h1>
        <p className="lede">{t("host.lede")}</p>
      </header>

      <nav className="seg-pick" aria-label={t("host.merchant")}>
        {demo.map((x) => (
          <Link key={x.id} href={`/host?m=${encodeURIComponent(x.id)}`} prefetch={false} aria-current={x.id === merchantId ? "page" : undefined}>
            {x.displayName}
          </Link>
        ))}
      </nav>
      <p className="muted host-note">{t("host.demoNote")}</p>

      <section className="host-list" aria-labelledby="open-title">
        <div className="host-list-head">
          <h2 id="open-title" className="card-title">{t("host.openHolds")}</h2>
          <p className="muted">{t("host.indexing", { n: config.confirmations })}</p>
        </div>
        <ActionNotice phase={phase} />
        {!deployed && <p className="note-warn">{t("host.noContracts")}</p>}
        {deployed && holds === null && (
          <p className={list.failed ? "note-bad" : "muted"} role="status">{list.failed ? t("errors.code.unavailable") : t("host.loading")}</p>
        )}
        {holds?.length === 0 && (
          <div className="card host-empty" data-testid="host-empty">
            <p>{t("host.empty", { merchant: m.displayName })}</p>
            <Link className="btn" href={`/stay/${encodeURIComponent(merchantId)}`} prefetch={false}>{t("host.emptyCta")}</Link>
          </div>
        )}
        {holds && holds.length > 0 && (
          <div className="host-grid">
            {holds.map((h) => (
              <HoldCard key={h.holdId} hold={h} locked={busy} onAction={(action, items) => void run(action, h.holdId, items)} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
