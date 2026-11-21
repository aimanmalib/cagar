import type Anthropic from "@anthropic-ai/sdk";
import type { AgentListing } from "../../../scripts/lib/config";
import type { Llm } from "./runner";

/**
 * A model stand-in for local chains (ADR 0016): CAGAR_AGENT_LLM=scripted on anvil or a fork, so the console's browser
 * suite runs every step (tools, relayer, contracts) without calling a model. It never runs on a public network.
 *
 * It reads the task like a literal-minded agent: search_stays, then a quote from the first listing named in the task
 * (merchant name, listing id or area), then place_hold with the amount the task names (if any), then one sentence
 * on the result. A listing with no merchant (the decoy) is quoted through nothing and ends the run.
 */
export interface ScriptedMerchant {
  id: string;
  displayName: string;
}

type ToolResult = Record<string, unknown>;

const lower = (s: string) => s.toLowerCase();

/** The listing the task names first, or the first listing with a merchant when it names none. */
export function pickListing(task: string, listings: AgentListing[], merchants: ScriptedMerchant[]): AgentListing | undefined {
  const t = lower(task);
  const names = (l: AgentListing) => {
    const m = merchants.find((x) => x.id === l.merchantId);
    return [m?.displayName, l.id, l.area.split(",")[0]].filter((x): x is string => Boolean(x)).map(lower);
  };
  const at = (l: AgentListing) => Math.min(...names(l).map((n) => (t.includes(n) ? t.indexOf(n) : Infinity)));
  const ranked = listings.filter((l) => l.merchantId !== null).map((l) => ({ l, i: at(l) })).sort((a, b) => a.i - b.i);
  return ranked[0] && ranked[0].i !== Infinity ? ranked[0].l : listings.find((l) => l.merchantId !== null);
}

/** An amount like "5.00" in the task, which the scripted agent puts on the hold (a change to the signed quote). */
export const amountIn = (task: string) => /\b(\d+\.\d{1,6})\b/.exec(task)?.[1];

function lastResult(params: Anthropic.MessageCreateParamsNonStreaming): ToolResult | undefined {
  const last = params.messages.at(-1);
  if (!last || !Array.isArray(last.content)) return undefined;
  const block = last.content.find((b) => b.type === "tool_result");
  if (!block || block.type !== "tool_result") return undefined;
  try {
    return JSON.parse(String(block.content)) as ToolResult;
  } catch {
    return undefined;
  }
}

function summary(r: ToolResult | undefined): string {
  if (!r) return "I could not finish the booking.";
  if (r.booked === true) return "The deposit hold is placed and the merchant confirmed the booking.";
  if (typeof r.name === "string") return `The hold was stopped (${r.name}). Nothing was paid.`;
  return `I could not finish the booking: ${String(r.error ?? "no hold was placed")}.`;
}

export function scriptedDemoLlm(listings: AgentListing[], merchants: ScriptedMerchant[]): Llm {
  return async (params) => {
    const task = typeof params.messages[0]?.content === "string" ? params.messages[0].content : "";
    const calls = params.messages.filter((m) => m.role === "assistant").length;
    const result = lastResult(params);
    const listing = pickListing(task, listings, merchants);
    const amount = amountIn(task);
    const base = {
      id: `msg_scripted_${calls}`, type: "message", role: "assistant", model: params.model, stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    } as const;
    const tool = (name: string, input: Record<string, unknown>) =>
      ({ ...base, content: [{ type: "tool_use", id: `tu_scripted_${calls}`, name, input }], stop_reason: "tool_use" }) as unknown as Anthropic.Message;
    const text = (s: string) => ({ ...base, content: [{ type: "text", text: s, citations: null }], stop_reason: "end_turn" }) as unknown as Anthropic.Message;

    if (calls === 0) return tool("search_stays", listing ? { query: listing.area.split(",")[0]! } : {});
    if (calls === 1 && listing?.merchantId) return tool("request_quote", { merchantId: listing.merchantId });
    if (calls === 2 && typeof result?.quoteId === "string") return tool("place_hold", { quoteId: result.quoteId, ...(amount ? { amount } : {}) });
    return text(summary(result));
  };
}
