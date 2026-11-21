import Anthropic from "@anthropic-ai/sdk";
import type { Llm } from "./runner";

/** The real model client (PRD D9). The key comes from the server env only; the tests use a scripted Llm instead. */
export function anthropicLlm(apiKey: string, timeoutMs: number): Llm {
  const client = new Anthropic({ apiKey, timeout: timeoutMs, maxRetries: 2 });
  return (params) => client.messages.create(params);
}
