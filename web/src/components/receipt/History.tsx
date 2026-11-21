"use client";

import { txUrl, type HoldEvent } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { formatUnits, short } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { CaptureLines } from "./CaptureLines";

function label(e: HoldEvent): { key: MessageKey; tone: "held" | "charged" | "returned" } {
  if (e.kind === "HoldAuthorized") return { key: "receipt.event.authorized", tone: "held" };
  if (e.kind === "Captured") return { key: "receipt.event.captured", tone: "charged" };
  return { key: e.data.expired ? "receipt.event.releasedExpired" : "receipt.event.releasedEarly", tone: "returned" };
}

/** Every indexed event of the hold, oldest first, each with its transaction (and capture lines). */
export function History({ events, indexing }: { events: HoldEvent[]; indexing: boolean }) {
  const { t, lang, config } = useApp();
  const fmtTime = (s: number) =>
    new Date(s * 1000).toLocaleString(lang === "ms" ? "ms-MY" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <section className="card" aria-labelledby="history-title">
      <h2 id="history-title" className="card-title">{t("receipt.history")}</h2>
      {indexing && <p className="muted" data-testid="history-indexing">{t("receipt.indexing", { n: config.confirmations })}</p>}
      <ol className="history">
        {events.map((e) => {
          const l = label(e);
          const url = txUrl(config.network?.explorer, e.txHash);
          return (
            <li key={`${e.blockNumber}-${e.logIndex}`} className={`ev ev-${l.tone}`} data-testid={`ev-${e.kind}`}>
              <div className="ev-top">
                <span className="ev-name">{t(l.key)}</span>
                {e.amount && (
                  <span className="amount">
                    {formatUnits(e.amount, config.token.decimals)} <small>{config.token.symbol}</small>
                  </span>
                )}
              </div>
              <p className="ev-meta muted">
                {fmtTime(e.blockTime)} · {t("receipt.block", { n: e.blockNumber })} · {t("receipt.tx")}{" "}
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer" className="hex">{short(e.txHash, 6)}</a>
                ) : (
                  <code className="hex" title={e.txHash}>{short(e.txHash, 6)}</code>
                )}
              </p>
              {e.kind === "Captured" && e.data.itemsHash && e.amount && <CaptureLines itemsHash={e.data.itemsHash} amount={e.amount} />}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
