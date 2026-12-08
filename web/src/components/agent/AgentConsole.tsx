"use client";

import { useApp } from "@/lib/app-context";
import { MandateCard } from "./MandateCard";
import { TaskBox } from "./TaskBox";
import { Transcript } from "./Transcript";
import { useAgentRun } from "./useAgentRun";
import { useMandate } from "./useMandate";

/**
 * `/agent` (PRD D9, D12; ADR 0016): mandate card, task box with the compromise switch, and the transcript of the
 * last run. The demo owner and the agent sign on the server; a run refreshes the mandate's open exposure.
 */
export function AgentConsole() {
  const { t, config } = useApp();
  const mandate = useMandate(config.web.txPollSeconds);
  const agent = useAgentRun(mandate.refresh);
  const v = mandate.view;
  const inactive = v !== null && (v.revoked || v.validUntil * 1000 < Date.now());
  const deployed = Boolean(config.network?.contracts);

  return (
    <main className="shell stay agent">
      <header className="stay-head">
        <p className="kicker">{t("agent.eyebrow")}</p>
        <h1>{t("agent.title")}</h1>
        <p className="lede">{t("agent.lede")}</p>
      </header>
      <p className="muted host-note">{t("agent.demoNote")}</p>
      {!deployed && <p className="note-warn">{t("host.noContracts")}</p>}
      <div className="agent-grid">
        <div className="agent-side">
          <MandateCard view={v} gone={mandate.gone} phase={mandate.phase} busy={mandate.busy || agent.busy || !deployed} onAct={(a) => void mandate.act(a)} />
          <TaskBox canRun={v !== null && deployed} inactive={inactive} busy={agent.busy || mandate.busy}
            onRun={(task, compromised, preset) => v && void agent.run(task, v.mandateId, compromised, preset)} />
        </div>
        <Transcript state={agent.state} />
      </div>
    </main>
  );
}
