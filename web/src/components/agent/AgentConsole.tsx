"use client";

import { runPlan } from "@/lib/agent-console";
import { useApp } from "@/lib/app-context";
import { MandateCard } from "./MandateCard";
import { TaskBox } from "./TaskBox";
import { Transcript } from "./Transcript";
import { useAgentRun } from "./useAgentRun";
import { useMandate } from "./useMandate";

/**
 * `/agent` (PRD D9, D12; ADR 0016): mandate card, task box with the compromise switch, and the transcript of the
 * last run. The demo owner and the agent sign on the server; a run refreshes the mandate's open exposure.
 * From an empty browser, Run first creates the demo mandate and then runs the task under it (V3, ADR 0057).
 */
export function AgentConsole() {
  const { t, config } = useApp();
  const mandate = useMandate(config.web.txPollSeconds);
  const agent = useAgentRun(mandate.refresh);
  const v = mandate.view;
  const inactive = v !== null && (v.revoked || v.validUntil * 1000 < Date.now());
  const deployed = Boolean(config.network?.contracts);
  const plan = runPlan({ deployed, savedId: mandate.id, hasView: v !== null });
  const onRun = async (task: string, compromised: boolean, preset?: string) => {
    const id = plan === "run" ? v!.mandateId : plan === "create-then-run" ? await mandate.act("create") : null;
    if (id) await agent.run(task, id, compromised, preset);
  };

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
          <TaskBox plan={plan} inactive={inactive} busy={agent.busy || mandate.busy}
            onRun={(task, compromised, preset) => void onRun(task, compromised, preset)} />
        </div>
        <Transcript state={agent.state} />
      </div>
    </main>
  );
}
