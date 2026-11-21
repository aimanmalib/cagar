"use client";

import Link from "next/link";
import { txUrl } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { short } from "@/lib/format";
import { failureText } from "@/lib/relay-errors";
import type { ActionPhase } from "./useHostAction";

/** The outcome of the last host action, kept above the list (a released hold leaves the list once indexed). */
export function ActionNotice({ phase }: { phase: ActionPhase }) {
  const { t, config } = useApp();
  if (phase.step === "idle") return null;
  const hash = "hash" in phase ? phase.hash : undefined;
  const url = hash ? txUrl(config.network?.explorer, hash) : null;
  let text: string;
  let tone = "notice";
  if (phase.step === "failed") {
    text = failureText(t, phase.failure);
    tone = "note-bad";
  } else if (phase.step === "confirmed") {
    text = t(phase.action === "capture" ? "host.tx.captureDone" : "host.tx.releaseDone", { n: phase.block });
    tone = "notice notice-ok";
  } else {
    text = t(phase.action === "capture" ? "host.tx.capture" : "host.tx.release");
  }
  return (
    <div className={tone} role={phase.step === "failed" ? "alert" : "status"} aria-live="polite" data-testid="host-notice" data-step={phase.step}>
      <p>{phase.step === "sending" ? t("host.form.busy") : text}</p>
      <p className="notice-meta">
        {hash && (
          <>
            {t("host.tx.view")}{" "}
            {url ? <a className="hex" href={url} target="_blank" rel="noreferrer">{short(hash, 6)}</a> : <code className="hex" title={hash}>{short(hash, 6)}</code>}
            {" · "}
          </>
        )}
        <Link href={`/r/${phase.holdId}`} prefetch={false}>{t("host.hold.receipt")}</Link>
      </p>
    </div>
  );
}
