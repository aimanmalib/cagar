import type Anthropic from "@anthropic-ai/sdk";
import type { Hash, Hex } from "viem";
import type { AgentConfig } from "../../../scripts/lib/config";
import { TOOLS, type Block, type RunState, type Tools } from "./tools";

/**
 * One agent run (ADR 0015): a manual Messages API tool-use loop. Every step lands in the transcript, which is stored
 * with the transaction hashes for audit and is what the console shows. The model client is injected: the real one
 * calls the Anthropic API, the tests pass a scripted one, so CI never calls a model.
 */
export type Llm = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;

export type Entry =
  | { kind: "task"; text: string }
  | { kind: "text"; text: string }
  | { kind: "tool_call"; id: string; name: string; input: unknown }
  | { kind: "tool_result"; id: string; name: string; ok: boolean; result: unknown; block?: Block; txHash?: Hash; holdId?: Hex }
  | { kind: "stop"; reason: string }
  | { kind: "error"; message: string };

/** booked = a hold placed and the merchant confirmed; blocked = every hold attempt was stopped. */
export type Outcome = "booked" | "held" | "blocked" | "no_hold" | "error";

export interface RunResult {
  outcome: Outcome;
  transcript: Entry[];
  txHashes: Hash[];
  holdIds: Hex[];
  usage: { inputTokens: number; outputTokens: number };
}

export interface RunInput {
  llm: Llm;
  tools: Tools;
  agent: AgentConfig;
  system: string;
  task: string;
  state: RunState;
}

function outcomeOf(t: Entry[], failed: boolean): Outcome {
  const results = t.filter((e) => e.kind === "tool_result" && e.name === "place_hold") as Extract<Entry, { kind: "tool_result" }>[];
  const booked = t.some((e) => e.kind === "tool_result" && e.ok && (e.result as { booked?: boolean }).booked === true);
  if (booked) return "booked";
  if (results.some((r) => r.ok)) return "held";
  if (failed) return "error";
  if (results.some((r) => r.block)) return "blocked";
  return "no_hold";
}

export async function runAgent(r: RunInput): Promise<RunResult> {
  const transcript: Entry[] = [{ kind: "task", text: r.task }];
  const txHashes: Hash[] = [];
  const holdIds: Hex[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: r.task }];
  let failed = false;

  try {
    for (let turn = 0; ; turn++) {
      if (turn >= r.agent.maxTurns) {
        transcript.push({ kind: "stop", reason: "max_turns" });
        break;
      }
      const res = await r.llm({
        model: r.agent.model,
        max_tokens: r.agent.maxTokens,
        output_config: { effort: r.agent.effort },
        system: r.system,
        tools: TOOLS,
        tool_choice: { type: "auto" },
        messages,
      });
      usage.inputTokens += res.usage.input_tokens;
      usage.outputTokens += res.usage.output_tokens;
      // The whole content goes back, thinking blocks included.
      messages.push({ role: "assistant", content: res.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const block of res.content) {
        if (block.type === "text" && block.text.trim()) transcript.push({ kind: "text", text: block.text });
        if (block.type !== "tool_use") continue;
        transcript.push({ kind: "tool_call", id: block.id, name: block.name, input: block.input });
        const input = (typeof block.input === "object" && block.input !== null ? block.input : {}) as Record<string, unknown>;
        let out;
        try {
          out = await r.tools.call(block.name, input, r.state);
        } catch (e) {
          out = { ok: false, result: { error: `The tool failed: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}` } };
        }
        const { ok, result, block: stopped, txHash, holdId } = out as Awaited<ReturnType<Tools["call"]>>;
        transcript.push({ kind: "tool_result", id: block.id, name: block.name, ok, result, ...(stopped ? { block: stopped } : {}), ...(txHash ? { txHash } : {}), ...(holdId ? { holdId } : {}) });
        if (txHash) txHashes.push(txHash);
        if (holdId && ok) holdIds.push(holdId);
        results.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(result), ...(ok ? {} : { is_error: true }) });
      }
      if (res.stop_reason !== "tool_use" || results.length === 0) {
        transcript.push({ kind: "stop", reason: res.stop_reason ?? "end_turn" });
        break;
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    failed = true;
    // The SDK's message names the HTTP status and type, never the key.
    transcript.push({ kind: "error", message: e instanceof Error ? (e.message.split("\n")[0] ?? "").slice(0, 300) : "The model call failed." });
  }
  return { outcome: outcomeOf(transcript, failed), transcript, txHashes, holdIds, usage };
}
