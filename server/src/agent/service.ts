import { randomUUID } from "node:crypto";
import { isHex, type Address, type Hex } from "viem";
import type { Mandate } from "@cagar/sdk";
import type { CagarConfig } from "../../../scripts/lib/config";
import { createIpResolver } from "../relayer/ip";
import { SlidingWindow, type Clock } from "../relayer/limits";
import type { RelayContext, RelayResponse } from "../relayer/relayer";
import { runAgent, type Llm } from "./runner";
import type { RunRecord, RunStore } from "./runs";
import type { Tools } from "./tools";

/**
 * The agent API behind POST /api/agent/run (PRD D9, ADR 0015). Order of checks:
 *   body → mandate on chain names our agent → concurrency → caps (global per day from the run store, per IP per day
 *   in memory) → run → store.
 * At a cap, while another run holds the agent (busy), or with no model key configured, the answer is a stored finished run of the SAME task in the SAME mode
 * (guard on or off), marked `replay: true`, so the console shows a real run of what the visitor asked for (PRD §5,
 * ADR 0052). With no such run the answer is `limit_no_recording` and no run at all: showing a different task's
 * run under this one would misreport what the contract does. A revoked or expired mandate is not refused here: the
 * run shows the guard or the contract stopping it.
 */
export interface AgentServiceOptions {
  config: CagarConfig;
  store: RunStore;
  /** Absent = no model key: every run is a replay. */
  llm?: Llm;
  system: string;
  agentAddress: Address;
  mandateOf(mandateId: Hex): Promise<Mandate>;
  /** Tools bound to one visitor's request context (the relayer and merchant API limit by IP). */
  toolsFor(ctx: RelayContext): Tools;
  now?: Clock;
  newId?: () => string;
}

const DAY = 86_400_000;
/** A preset name sent by the console (the task's words differ per language; the preset does not). */
const PRESET = /^[a-z][a-z_]{0,31}$/;

interface RunRequest {
  task: string;
  compromised: boolean;
  mandateId: Hex;
  preset?: string;
}
const refuse = (status: number, error: string, message: string): RelayResponse => ({ status, body: { ok: false, error, message } });

export function createAgentService(o: AgentServiceOptions) {
  const a = o.config.agent;
  const now = o.now ?? Date.now;
  const newId = o.newId ?? randomUUID;
  const ips = createIpResolver(o.config.relayer);
  const perIp = new SlidingWindow(a.runsPerIpPerDay, DAY, now);
  let running = 0;

  function replay(reason: string, req: RunRequest): RelayResponse {
    const match = o.store.lastReplayableOf({ preset: req.preset, task: req.task, compromised: req.compromised });
    if (!match && reason === "busy") return refuse(429, "busy", "The agent is busy with another run. Try again in a minute.");
    if (!match) {
      return refuse(429, "limit_no_recording", "The run limit is reached and there is no recorded run of this task in this mode yet. Try again tomorrow.");
    }
    return { status: 200, body: { ok: true, replay: true, reason, run: match } };
  }

  function parse(body: unknown): RunRequest | string {
    const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    const task = typeof b.task === "string" ? b.task.trim() : "";
    if (!task) return "task must be a non-empty string";
    if (task.length > a.maxTaskChars) return `task must be at most ${a.maxTaskChars} characters`;
    if (b.compromised !== undefined && typeof b.compromised !== "boolean") return "compromised must be true or false";
    if (typeof b.mandateId !== "string" || !isHex(b.mandateId) || b.mandateId.length !== 66) return "mandateId must be 32 bytes of hex";
    if (b.preset !== undefined && (typeof b.preset !== "string" || !PRESET.test(b.preset))) return "preset must be a short lower-case name";
    const preset = typeof b.preset === "string" ? b.preset : undefined;
    return { task, compromised: b.compromised === true, mandateId: b.mandateId.toLowerCase() as Hex, ...(preset ? { preset } : {}) };
  }

  async function run(body: unknown, ctx: RelayContext): Promise<RelayResponse> {
    const req = parse(body);
    if (typeof req === "string") return refuse(400, "bad_request", req);
    let mandate: Mandate;
    try {
      mandate = await o.mandateOf(req.mandateId);
    } catch {
      return refuse(400, "unknown_mandate", "No mandate with this id is registered.");
    }
    if (mandate.agent.toLowerCase() !== o.agentAddress.toLowerCase()) {
      return refuse(400, "other_agent", "This mandate names another agent, so this server cannot act on it.");
    }
    if (!o.llm) return replay("no_model", req);
    if (running >= a.concurrentRuns) return replay("busy", req);
    const started = new Date(now()).toISOString();
    if (o.store.countDay(started.slice(0, 10)) >= a.runsPerDay) return replay("daily_limit", req);
    if (!perIp.take(ips.clientIp(ctx.headers, ctx.socketPeer))) return replay("ip_limit", req);

    const record: RunRecord = {
      id: newId(), startedAt: started, finishedAt: null, model: a.model, task: req.task, compromised: req.compromised, ...(req.preset ? { preset: req.preset } : {}),
      mandateId: req.mandateId, outcome: "running", transcript: [], txHashes: [], holdIds: [], usage: { inputTokens: 0, outputTokens: 0 },
    };
    o.store.save(record);
    running++;
    try {
      const result = await runAgent({
        llm: o.llm, tools: o.toolsFor(ctx), agent: a, system: o.system, task: req.task,
        state: { mandateId: req.mandateId, mandate, compromised: req.compromised, quotes: new Map() },
      });
      Object.assign(record, result, { finishedAt: new Date(now()).toISOString() });
    } finally {
      running--;
      if (record.outcome === "running") Object.assign(record, { outcome: "error", finishedAt: new Date(now()).toISOString() });
      o.store.save(record);
    }
    return { status: 200, body: { ok: true, replay: false, run: record } };
  }

  return {
    run,
    get: (id: string) => o.store.get(id),
    recent: (limit: number) => o.store.recent(limit),
  };
}

export type AgentService = ReturnType<typeof createAgentService>;
