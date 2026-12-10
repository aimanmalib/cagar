"use client";

import Link from "next/link";
import { recordedOn } from "@/lib/agent-console";
import { txUrl, type RunEntry } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { short } from "@/lib/format";
import { refusalOnChain } from "@/lib/agent-refusal";
import { failureText } from "@/lib/relay-errors";
import { AgentText } from "./agent-text";
import type { RunState } from "./useAgentRun";

type Result = Extract<RunEntry, { kind: "tool_result" }>;

/** One line for what a tool returned. The result itself is the agent's English working data, shown as is. */
function resultLine(e: Result): string {
  const r = e.result;
  if (Array.isArray(r.stays)) return (r.stays as { name: string; area: string }[]).map((s) => `${s.name} (${s.area})`).join(" · ");
  if (typeof r.quoteId === "string") return `${String(r.merchant)}: ${String(r.amount)}, ${String(r.holdSeconds)} s`;
  if (typeof r.status === "string" && typeof r.held === "string") return `${r.status}: ${r.held} / ${String(r.charged)}`;
  if (typeof r.amount === "string") return String(r.amount);
  if (typeof r.error === "string") return r.error;
  return JSON.stringify(r);
}

const inputText = (input: unknown) => (input && typeof input === "object" && Object.keys(input).length > 0 ? JSON.stringify(input) : "");

/** The run: outcome, mode, a Replay label when it is a replay, then every step with who stopped what (PRD D9, D12). */
export function Transcript({ state }: { state: RunState }) {
  const { t } = useApp();
  return (
    <section className="card run" aria-labelledby="run-title" aria-busy={state.step === "running"}>
      <h2 id="run-title" className="card-title">{t("agent.run.title")}</h2>
      {state.step === "idle" && <p className="muted">{t("agent.run.empty")}</p>}
      {state.step === "running" && <p className="notice" role="status" data-testid="run-busy">{t("agent.task.running")}</p>}
      {state.step === "failed" && (
        <p className="note-bad" role="alert" data-testid="run-failed">
          {failureText(t, state.failure)}
        </p>
      )}
      {state.step === "done" && <RunView answer={state.answer} />}
    </section>
  );
}

function RunView({ answer }: { answer: Extract<RunState, { step: "done" }>["answer"] }) {
  const { t, lang, config } = useApp();
  const { run } = answer;
  const link = (hash: string) => {
    const url = txUrl(config.network?.explorer, hash);
    return url ? <a className="hex" href={url} target="_blank" rel="noreferrer">{short(hash, 6)}</a> : <code className="hex" title={hash}>{short(hash, 6)}</code>;
  };
  return (
    <div className="run-body" data-testid="run" data-outcome={run.outcome} data-replay={answer.replay ? "yes" : "no"}>
      <div className="run-head">
        {answer.replay && <span className="pill pill-replay" data-testid="replay">{t("agent.run.replay")}</span>}
        <span className={`pill pill-outcome-${run.outcome}`} data-testid="outcome">{t(`agent.run.outcome.${run.outcome}`)}</span>
        <span className="tag">{t(run.compromised ? "agent.run.mode.compromised" : "agent.run.mode.guarded")}</span>
        <span className="muted run-model">{t("agent.run.model", { model: run.model })}</span>
      </div>
      {answer.replay && answer.reason && (
        <p className="note-warn" data-testid="replay-why" data-reason={answer.reason}>
          {t(`agent.run.replayWhy.${answer.reason}`)} {t("agent.run.recordedOn", { date: recordedOn(run.startedAt, lang) })}
        </p>
      )}
      <ol className="steps-log">
        {run.transcript.map((e, i) => {
          if (e.kind === "stop" && (e.reason === "end_turn" || e.reason === "tool_use")) return null;
          const onChain = e.kind === "tool_result" ? refusalOnChain(config, e.block) : null;
          return (
            <li key={i} className={`log log-${e.kind}${e.kind === "tool_result" ? (e.ok ? " log-ok" : " log-no") : ""}`} data-testid={`log-${e.kind}`}>
              {e.kind === "task" && (<><p className="log-k">{t("agent.run.task")}</p><p>{e.text}</p></>)}
              {e.kind === "text" && (<><p className="log-k">{t("agent.run.agent")}</p><p className="log-text"><AgentText text={e.text} /></p></>)}
              {e.kind === "tool_call" && (
                <>
                  <p className="log-k">{t("agent.run.calls", { name: e.name })}</p>
                  {inputText(e.input) && <code className="log-code">{inputText(e.input)}</code>}
                </>
              )}
              {e.kind === "tool_result" && (
                <>
                  <p className="log-k">{e.ok ? t("agent.run.returned") : t("agent.run.failed")}</p>
                  {e.block ? (
                    <div className="log-block" data-testid="blocked" data-by={e.block.by} data-name={e.block.name}>
                      <p className="log-by">{t(`agent.run.by.${e.block.by}`)}</p>
                      <p>{e.block.by === "relayer" ? resultLine(e) : failureText(t, { error: "reverted", revert: e.block.name })}</p>
                    </div>
                  ) : (
                    <p className="log-text">{e.name === "place_hold" && e.ok ? t("agent.run.held") : resultLine(e)}</p>
                  )}
                  {onChain && (
                    <p className="notice-meta" data-testid="seen-on-chain">
                      <a href={onChain} target="_blank" rel="noreferrer">{t("agent.run.onChain.link")}</a> {t("agent.run.onChain.note")}
                    </p>
                  )}
                  {e.result.booked === true && <p className="log-good" data-testid="booked">{t("agent.run.booked")}</p>}
                  {(e.txHash || e.holdId) && (
                    <p className="notice-meta">
                      {e.txHash && <>{t("agent.run.tx")} {link(e.txHash)}</>}
                      {e.txHash && e.holdId && " · "}
                      {e.holdId && e.ok && <Link href={`/r/${e.holdId}`} prefetch={false} data-testid="run-receipt">{t("agent.run.receipt")}</Link>}
                    </p>
                  )}
                </>
              )}
              {e.kind === "stop" && <p className="muted">{t("agent.run.stop", { reason: e.reason })}</p>}
              {e.kind === "error" && <p className="note-bad">{t("agent.run.error", { message: e.message })}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
