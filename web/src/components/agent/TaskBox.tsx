"use client";

import { useState } from "react";
import type { RunPlan } from "@/lib/agent-console";
import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";

/** Preset tasks: the text lives in the locales, so each language has its own (PRD D12). */
const PRESETS = ["book", "outside", "over", "inject"] as const;
type Preset = (typeof PRESETS)[number];
const key = (p: Preset, part: "label" | "text") => `agent.task.preset.${p}.${part}` as MessageKey;

/**
 * The task box: a preset or the visitor's own words, the "Assume the model is compromised" switch, and Run.
 * With no mandate yet, Run creates the demo mandate first and then runs (V3); a revoked or expired one may still
 * run, to watch the guard or the contract refuse.
 */
export function TaskBox({ plan, inactive, busy, onRun }: {
  plan: RunPlan;
  inactive: boolean;
  busy: boolean;
  /** `preset` is sent only while the preset's own words are in the box, so a replay can match it across languages. */
  onRun: (task: string, compromised: boolean, preset?: string) => void;
}) {
  const { t, config } = useApp();
  const max = config.agent.maxTaskChars;
  const [preset, setPreset] = useState<Preset | null>("book");
  const [own, setOwn] = useState<string | null>(null);
  const [compromised, setCompromised] = useState(false);
  const task = own ?? (preset ? t(key(preset, "text")) : "");
  const canRun = plan === "run" || plan === "create-then-run";
  const ready = canRun && !busy && task.trim().length > 0;

  return (
    <section className="card task" aria-labelledby="task-title">
      <h2 id="task-title" className="card-title">{t("agent.task.title")}</h2>
      <fieldset className="presets">
        <legend>{t("agent.task.presets")}</legend>
        <div className="preset-row">
          {PRESETS.map((p) => (
            <button key={p} type="button" className="preset" aria-pressed={own === null && preset === p} data-testid={`preset-${p}`}
              onClick={() => { setPreset(p); setOwn(null); }}>
              {t(key(p, "label"))}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="task-label" htmlFor="task-text">{t("agent.task.label")}</label>
      <textarea id="task-text" className="task-text" rows={3} maxLength={max} value={task} data-testid="task-text"
        onChange={(e) => { setOwn(e.target.value); setPreset(null); }} />
      <p className="task-count muted" aria-live="polite">{t("agent.task.count", { n: task.length, max })}</p>

      <label className="switch">
        <input type="checkbox" role="switch" checked={compromised} onChange={(e) => setCompromised(e.target.checked)} data-testid="compromised" />
        <span className="switch-track" aria-hidden="true"><span className="switch-thumb" /></span>
        <span className="switch-text">
          <span className="switch-label">{t("agent.compromise.label")}</span>
          <span className="switch-help muted">{t("agent.compromise.help")}</span>
        </span>
      </label>

      {plan === "create-then-run" && <p className="muted" data-testid="need-mandate">{t("agent.task.needMandate")}</p>}
      {plan === "run" && inactive && <p className="note-warn">{t("agent.task.inactive")}</p>}
      <div className="task-actions">
        <button type="button" className="btn" disabled={!ready} onClick={() => onRun(task.trim(), compromised, own === null && preset ? preset : undefined)} data-testid="run-agent">
          {t(plan === "create-then-run" ? "agent.task.createAndRun" : "agent.task.run")}
        </button>
      </div>
    </section>
  );
}
