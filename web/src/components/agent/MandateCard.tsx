"use client";

import { txUrl, type MandateView } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { formatUnits, short } from "@/lib/format";
import { failureText } from "@/lib/relay-errors";
import type { MandateAction, MandatePhase } from "./useMandate";

/**
 * The mandate card (PRD D12): limits per hold and in total, longest hold, validity and allowed merchants, read from
 * chain once a mandate exists; before that, the terms a new demo mandate will get (config demoMandate). Create and
 * Revoke send one transaction each; the notice under the buttons follows it to its block.
 */
export function MandateCard({ view, gone, phase, busy, onAct }: {
  view: MandateView | null;
  gone: boolean;
  phase: MandatePhase;
  busy: boolean;
  onAct: (a: MandateAction) => void;
}) {
  const { t, lang, config } = useApp();
  const { token, demoMandate, merchants } = config;
  const d = token.decimals;
  const name = (id: string | null, address?: string) => merchants.find((m) => m.id === id)?.displayName ?? (address ? short(address) : "?");
  const date = (s: number) => new Date(s * 1000).toLocaleDateString(lang === "ms" ? "ms-MY" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
  const expired = view ? view.validUntil * 1000 < Date.now() : false;
  const status = view ? (view.revoked ? "revoked" : expired ? "expired" : "active") : null;

  const rows: [string, string, string?][] = view
    ? [
        [t("agent.mandate.perHold"), `${formatUnits(view.maxPerHold, d)} ${token.symbol}`],
        [t("agent.mandate.exposure"), `${formatUnits(view.maxOpenExposure, d)} ${token.symbol}`],
        [t("agent.mandate.inUse"), `${formatUnits(view.openExposure, d)} ${token.symbol}`, "in-use"],
        [t("agent.mandate.longest"), t("agent.mandate.hours", { n: Math.round(view.maxHoldSeconds / 3600) })],
        [t("agent.mandate.validUntil"), date(view.validUntil)],
      ]
    : [
        [t("agent.mandate.perHold"), `${demoMandate.maxPerHold} ${token.symbol}`],
        [t("agent.mandate.exposure"), `${demoMandate.maxOpenExposure} ${token.symbol}`],
        [t("agent.mandate.longest"), t("agent.mandate.hours", { n: Math.round(demoMandate.maxHoldSeconds / 3600) })],
        [t("agent.mandate.validFor"), t("agent.mandate.days", { n: demoMandate.validDays })],
      ];
  const allowed = view ? view.merchants.map((m) => name(m.merchantId, m.address)) : merchants.filter((m) => m.inDemoMandate).map((m) => m.displayName);
  const canRevoke = view !== null && view.demo && !view.revoked;

  return (
    <section className="card mandate" aria-labelledby="mandate-title" data-testid="mandate" data-status={status ?? "none"}>
      <div className="mandate-top">
        <h2 id="mandate-title" className="card-title">{t("agent.mandate.title")}</h2>
        {status && <span className={`pill pill-${status}`} data-testid="mandate-status">{t(`agent.mandate.${status}`)}</span>}
      </div>
      {!view && <p className="muted">{gone ? t("agent.mandate.gone") : t("agent.mandate.none")}</p>}
      {!view && <p className="mandate-sub">{t("agent.mandate.newTerms")}</p>}
      <dl className="mandate-terms">
        {rows.map(([k, v, id]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="amount" data-testid={id ? `mandate-${id}` : undefined}>{v}</dd>
          </div>
        ))}
        <div className="mandate-merchants">
          <dt>{t("agent.mandate.merchants")}</dt>
          <dd>
            <ul>{allowed.map((m) => <li key={m}>{m}</li>)}</ul>
          </dd>
        </div>
      </dl>
      {view && (
        <p className="mandate-id muted">
          {t("agent.mandate.id")} <code className="hex" title={view.mandateId} data-testid="mandate-id">{short(view.mandateId, 6)}</code>
        </p>
      )}
      {view?.revoked && <p className="note-warn">{t("agent.mandate.revokedNote")}</p>}
      <div className="mandate-actions">
        {canRevoke ? (
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => onAct("revoke")} data-testid="mandate-revoke">
            {t("agent.mandate.revoke")}
          </button>
        ) : (
          <button type="button" className="btn" disabled={busy} onClick={() => onAct("create")} data-testid="mandate-create">
            {view ? t("agent.mandate.again") : t("agent.mandate.create")}
          </button>
        )}
      </div>
      <MandateNotice phase={phase} />
    </section>
  );
}

function MandateNotice({ phase }: { phase: MandatePhase }) {
  const { t, config } = useApp();
  if (phase.step === "idle" || phase.step === "confirmed") return null;
  const hash = "hash" in phase ? phase.hash : undefined;
  const url = hash ? txUrl(config.network?.explorer, hash) : null;
  const text =
    phase.step === "failed" ? failureText(t, phase.failure)
    : phase.step === "sending" ? t("agent.mandate.sending")
    : t(phase.action === "create" ? "agent.mandate.creating" : "agent.mandate.revoking");
  return (
    <div className={phase.step === "failed" ? "note-bad" : "notice"} role={phase.step === "failed" ? "alert" : "status"} data-testid="mandate-notice" data-step={phase.step}>
      <p>{text}</p>
      {hash && (
        <p className="notice-meta">
          {t("agent.mandate.tx")}{" "}
          {url ? <a className="hex" href={url} target="_blank" rel="noreferrer">{short(hash, 6)}</a> : <code className="hex" title={hash}>{short(hash, 6)}</code>}
        </p>
      )}
    </div>
  );
}
