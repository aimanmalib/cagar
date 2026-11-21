"use client";

import Link from "next/link";
import { isFailure, type ApiFailure, type HoldEvent, type HoldState } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { formatUnits, share, short } from "@/lib/format";
import { usePoll } from "@/lib/usePoll";
import { History } from "./History";

/**
 * `/r/<holdId>`: the hold as the vault holds it now (/api/holds/<id>/state) next to its indexed history
 * (/api/holds/<id>), both read again every web.receiptPollSeconds (PRD D12; ADR 0012).
 */
export function Receipt({ holdId }: { holdId: `0x${string}` }) {
  const { t, lang, config } = useApp();
  const { token, web, merchants } = config;
  const every = web.receiptPollSeconds;
  const state = usePoll<HoldState | ApiFailure>(`/api/holds/${holdId}/state`, every);
  const history = usePoll<{ events: HoldEvent[] } | ApiFailure>(`/api/holds/${holdId}`, every);
  const hold = state.data && !isFailure(state.data) ? state.data : null;
  const events = history.data && !isFailure(history.data) ? history.data.events : [];

  if (!hold) {
    const missing = state.data && isFailure(state.data) && state.data.error === "not_found";
    return (
      <main className="shell narrow receipt">
        <p className="kicker">{t("receipt.title")}</p>
        <p className={missing ? "note-warn" : "muted"} role="status" data-testid="receipt-wait">
          {missing ? t("receipt.notFound") : state.failed ? t("errors.code.unavailable") : t("receipt.loading")}
        </p>
        <code className="hex">{holdId}</code>
      </main>
    );
  }

  const d = token.decimals;
  const amt = (v: string) => formatUnits(v, d);
  const name = merchants.find((m) => m.id === hold.merchantId)?.displayName ?? short(hold.merchant);
  const ends = new Date(hold.expiresAt * 1000).toLocaleString(lang === "ms" ? "ms-MY" : "en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const charged = share(amt(hold.captured), amt(hold.authorized), d);
  const returned = share(amt(hold.released), amt(hold.authorized), d);

  return (
    <main className="shell receipt">
      <header className="stay-head">
        <p className="kicker">{t("receipt.title")}</p>
        <h1>
          {name}{" "}
          <span className={`pill pill-${hold.status}`} data-testid="receipt-status">{t(`receipt.status.${hold.status}`)}</span>
        </h1>
        <p className="lede">{t("receipt.lede")}</p>
      </header>

      <div className="stay-grid">
        <div className="stay-col">
          <section className="card" aria-label={t("receipt.held")}>
            <dl className="totals">
              <div className="t-held"><dt>{t("receipt.held")}</dt><dd className="amount" data-testid="receipt-held">{amt(hold.authorized)}</dd></div>
              <div className="t-charged"><dt>{t("receipt.charged")}</dt><dd className="amount">{amt(hold.captured)}</dd></div>
              <div className="t-returned"><dt>{t("receipt.returned")}</dt><dd className="amount">{amt(hold.released)}</dd></div>
              <div className="t-remaining"><dt>{t("receipt.remaining")}</dt><dd className="amount">{amt(hold.remaining)}</dd></div>
            </dl>
            <div className="slip-bar receipt-bar" role="img" aria-label={`${t("receipt.charged")} ${amt(hold.captured)}, ${t("receipt.returned")} ${amt(hold.released)}, ${t("receipt.remaining")} ${amt(hold.remaining)} ${token.symbol}`}>
              {charged > 0 && <span className="seg seg-charged" style={{ width: `${charged * 100}%` }} />}
              {returned > 0 && <span className="seg seg-returned" style={{ width: `${returned * 100}%` }} />}
            </div>
            <dl className="kv receipt-kv">
              <div><dt>{t("receipt.merchant")}</dt><dd>{name}</dd></div>
              <div><dt>{t("receipt.payer")}</dt><dd><code className="hex">{hold.payer}</code></dd></div>
              <div><dt>{hold.status === "open" ? t("receipt.ends") : t("receipt.endedAt")}</dt><dd>{ends}</dd></div>
              <div><dt>{t("receipt.holdId")}</dt><dd><code className="hex">{hold.holdId}</code></dd></div>
              {hold.mandateId && <div><dt>{t("receipt.byAgent", { id: short(hold.mandateId) })}</dt><dd><code className="hex">{hold.mandateId}</code></dd></div>}
            </dl>
          </section>
          {hold.merchantId && (
            <Link className="link-btn" href={`/stay/${hold.merchantId}`} prefetch={false}>{t("stay.done.again")}</Link>
          )}
        </div>
        <div className="stay-col">
          <History events={events} indexing={events.length === 0 || (hold.status === "closed" && !events.some((e) => e.kind === "Released"))} />
        </div>
      </div>
    </main>
  );
}
