"use client";

import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";

/** docs/TEST-RESULTS.md section the figures come from (GitHub heading anchor). */
const RESULTS_ANCHOR = "docs/TEST-RESULTS.md#spending-budget-vs-hold-mandate-measured-2026-12-07";

const ROWS: { id: "budget" | "mandate" | "drill"; value: MessageKey; label: MessageKey }[] = [
  { id: "budget", value: "home.measured.budget.value", label: "home.measured.budget.label" },
  { id: "mandate", value: "home.measured.mandate.value", label: "home.measured.mandate.label" },
  { id: "drill", value: "home.measured.drill.value", label: "home.measured.drill.label" },
];

/**
 * Measured on Aevum: the spending-budget vs hold-mandate totals and the compromised-mode drill, as a ledger after the
 * three steps. The figures live in the locale files (home.measured), and web/src/lib/measured.test.ts checks them
 * against docs/TEST-RESULTS.md, so a new measurement changes the locales, not this file.
 */
export function Measured() {
  const { t, config } = useApp();
  const { token, demoMandate, web } = config;
  return (
    <section aria-labelledby="measured-title" className="band measured" data-testid="measured">
      <div className="band-head">
        <h2 id="measured-title">{t("home.measured.title")}</h2>
        <p>
          {t("home.measured.body", {
            maxPerHold: demoMandate.maxPerHold,
            maxOpenExposure: demoMandate.maxOpenExposure,
            symbol: token.symbol,
          })}
        </p>
        <a className="ledger-link" href={`${web.repoUrl}/blob/main/${RESULTS_ANCHOR}`} target="_blank" rel="noreferrer">
          {t("home.measured.link")}
        </a>
      </div>
      <dl className="tally measure">
        {ROWS.map((r) => (
          <div key={r.id} className={`tally-row measure-${r.id}`} data-testid={`measured-${r.id}`}>
            <dt>{t(r.label)}</dt>
            <dd className="amount">{t(r.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
