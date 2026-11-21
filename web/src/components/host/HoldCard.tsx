"use client";

import Link from "next/link";
import { useState } from "react";
import type { HostHold } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { addAmounts, clockTime, formatUnits, parseAmount, short } from "@/lib/format";
import type { HostAction } from "./useHostAction";

/**
 * One open hold on the host board: what is held, charged and left, a charge form limited to the published price
 * list (lines over what is left cannot be sent), and Release. The contract checks everything again.
 */
export function HoldCard({ hold, locked, onAction }: {
  hold: HostHold;
  locked: boolean;
  onAction: (action: HostAction, items?: string[]) => void;
}) {
  const { t, lang, config } = useApp();
  const { token, captureItems } = config;
  const d = token.decimals;
  const [picked, setPicked] = useState<string[]>([]);
  const lines = captureItems.filter((it) => picked.includes(it.id));
  const total = addAmounts(lines.map((it) => it.amount), d);
  const left = formatUnits(hold.remaining, d);
  const over = parseAmount(total, d) > BigInt(hold.remaining);
  const canCapture = !locked && !hold.expired && lines.length > 0 && !over;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <article className="card hold-card" data-testid="host-hold" data-hold={hold.holdId}>
      <div className="hc-top">
        <h3 className="hc-title">{t("host.hold.title", { id: short(hold.holdId) })}</h3>
        <span className={`pill ${hold.expired ? "pill-ended" : "pill-open"}`}>
          {hold.expired ? clockTime(hold.expiresAt, lang) : t("host.hold.ends", { time: clockTime(hold.expiresAt, lang) })}
        </span>
      </div>
      <dl className="totals hc-totals">
        <div className="t-held"><dt>{t("host.hold.held")}</dt><dd className="amount">{formatUnits(hold.amount, d)}</dd></div>
        <div className="t-charged"><dt>{t("host.hold.charged")}</dt><dd className="amount">{formatUnits(hold.captured, d)}</dd></div>
        <div className="t-remaining"><dt>{t("host.hold.left")}</dt><dd className="amount" data-testid="hold-left">{left}</dd></div>
      </dl>
      <p className="hc-guest muted">
        {t("host.hold.guest")} <code className="hex" title={hold.payer}>{short(hold.payer)}</code>
        {hold.mandateId && <span className="tag">{t("host.hold.byAgent")}</span>}
      </p>
      {hold.expired && <p className="note-warn">{t("host.hold.expired", { time: clockTime(hold.expiresAt, lang) })}</p>}

      {!hold.expired && (
        <fieldset className="pick" disabled={locked}>
          <legend>{t("host.form.legend")}</legend>
          {captureItems.map((it) => (
            <label key={it.id} className="pick-line">
              <input type="checkbox" checked={picked.includes(it.id)} onChange={() => toggle(it.id)} data-testid={`pick-${it.id}`} />
              <span className="pick-label">{it.label[lang]}</span>
              <span className="amount">{it.amount}</span>
            </label>
          ))}
          <p className="pick-total">
            <span>{t("host.form.total")}</span>
            <span className="amount">{total} <small>{token.symbol}</small></span>
          </p>
          {over && <p className="note-bad" data-testid="over-note">{t("host.form.over", { left, symbol: token.symbol })}</p>}
        </fieldset>
      )}

      <div className="hc-actions">
        {!hold.expired && (
          <button type="button" className="btn" disabled={!canCapture} data-testid="capture"
            onClick={() => { onAction("capture", lines.map((it) => it.id)); setPicked([]); }}>
            {lines.length === 0 ? t("host.form.pickOne") : t("host.form.capture", { amount: total, symbol: token.symbol })}
          </button>
        )}
        <button type="button" className="btn btn-quiet" disabled={locked} onClick={() => onAction("release")} data-testid="release">
          {t("host.form.release")}
        </button>
        <Link className="link-btn" href={`/r/${hold.holdId}`} prefetch={false}>{t("host.hold.receipt")}</Link>
      </div>
    </article>
  );
}
