"use client";

import { CheckIcon, CrossIcon } from "@/components/Icons";
import { txUrl } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { short } from "@/lib/format";
import type { MessageKey } from "@/lib/i18n";
import { stepsDone, type Phase } from "./useHoldFlow";

const STEPS: { title: MessageKey; body: MessageKey }[] = [
  { title: "stay.timeline.signed", body: "stay.timeline.signedBody" },
  { title: "stay.timeline.submitted", body: "stay.timeline.submittedBody" },
  { title: "stay.timeline.confirmed", body: "stay.timeline.confirmedBody" },
];

/** Signed → Submitted → Confirmed, with the transaction link once there is one (PRD D12). */
export function Timeline({ phase }: { phase: Phase }) {
  const { t, config } = useApp();
  const done = stepsDone(phase);
  const failed = phase.step === "failed";
  const busy = phase.step !== "idle" && !failed && done < 3;
  const hash = "hash" in phase ? phase.hash : undefined;
  const block = phase.step === "confirmed" ? phase.block : 0;
  const url = hash ? txUrl(config.network?.explorer, hash) : null;

  return (
    <section className="card" aria-labelledby="timeline-title">
      <h2 id="timeline-title" className="card-title">{t("stay.timeline.title")}</h2>
      <ol className="timeline">
        {STEPS.map((s, i) => {
          const state = i < done ? "done" : failed && i === done ? "failed" : busy && i === done ? "active" : "pending";
          return (
            <li key={s.title} className={`tl tl-${state}`} data-testid={`tl-${i}`} data-state={state}>
              <span className="tl-dot" aria-hidden="true">
                {state === "done" ? <CheckIcon /> : state === "failed" ? <CrossIcon /> : i + 1}
              </span>
              <div className="tl-text">
                <p className="tl-title">
                  {t(s.title)} <span className="visually-hidden">({t(`stay.timeline.${state === "failed" ? "pending" : state}`)})</span>
                </p>
                {state === "done" && <p className="tl-body">{t(s.body, { block })}</p>}
                {i === 1 && hash && (
                  <p className="tl-tx">
                    <span className="muted">{t("stay.timeline.tx")}</span>{" "}
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer" className="hex">{short(hash, 6)}</a>
                    ) : (
                      <>
                        <code className="hex" data-testid="tx-hash" title={hash}>{short(hash, 6)}</code>{" "}
                        <span className="muted">({t("stay.timeline.noExplorer")})</span>
                      </>
                    )}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
