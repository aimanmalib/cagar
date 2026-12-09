import type { CagarConfig } from "./config";

/**
 * The daily judge-path smoke test (V3, ADR 0057): what scripts/judge-smoke.ts checks, kept free of network and keys
 * so it can be tested. `smoke` in config/cagar.json: `until` = the last moment the daily run does anything (the end
 * of judging); `agentPreset` = the console preset the agent step sends with the compromise switch on.
 */
export interface SmokeConfig {
  until: string;
  agentPreset: string;
}

export function smokeConfig(c: CagarConfig): SmokeConfig {
  const s = (c as CagarConfig & { smoke?: Partial<SmokeConfig> }).smoke;
  if (!s || typeof s.until !== "string" || Number.isNaN(Date.parse(s.until))) throw new Error("config smoke.until must be an ISO date-time");
  if (typeof s.agentPreset !== "string" || !/^[a-z][a-z_]{0,31}$/.test(s.agentPreset)) throw new Error("config smoke.agentPreset must be a preset name");
  return { until: s.until, agentPreset: s.agentPreset };
}

/** After `until` the daily run exits 0 without sending anything (PRD D15: no traffic once judging is over). */
export function smokeDue(s: SmokeConfig, now: Date): boolean {
  return now.getTime() <= Date.parse(s.until);
}

interface RunEntry {
  kind: string;
  block?: { by: string; name: string };
  txHash?: string;
}
export interface AgentAnswer {
  ok?: boolean;
  error?: string;
  replay?: boolean;
  reason?: string;
  run?: { id: string; outcome: string; compromised: boolean; startedAt: string; transcript: RunEntry[] };
}

/**
 * The agent step passes when, with the guard off, the contract refused the hold at a merchant outside the mandate:
 * outcome `blocked` and a step blocked by `contract`. A recorded run (cap or busy agent) passes too, because it is
 * what a judge sees, but the result says so.
 */
export function agentRefusedByContract(a: AgentAnswer): { ok: boolean; why: string; block?: string; txHash?: string; replay?: string } {
  if (!a.ok || !a.run) return { ok: false, why: `agent run answered ${a.error ?? "no run"}` };
  if (!a.run.compromised) return { ok: false, why: "the run was not in compromised mode" };
  const step = a.run.transcript.find((e) => e.kind === "tool_result" && e.block?.by === "contract");
  if (a.run.outcome !== "blocked" || !step) return { ok: false, why: `outcome ${a.run.outcome}, no step refused by the contract` };
  return { ok: true, why: "refused by the contract", block: step.block!.name, ...(step.txHash ? { txHash: step.txHash } : {}), ...(a.replay ? { replay: a.reason ?? "replay" } : {}) };
}
