import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { signerFor } from "../../../scripts/lib/accounts";
import { context, merchantApiFromEnv, relayerFromEnv } from "../env";
import { viemAgentChain } from "./chain";
import { anthropicLlm } from "./llm";
import { openRunStore } from "./runs";
import { createAgentService, type AgentService } from "./service";
import { createTools } from "./tools";

/**
 * The agent service from the environment (ADR 0015), once per process:
 * - HACKATHON_ANTHROPIC_KEY: the model key. Unset = replay only (the console still shows the last stored run).
 * - AGENT_PRIVATE_KEY: the agent key on non-local networks (local networks use anvil's public account).
 * - CAGAR_AGENT_DB: SQLite file of stored runs. Default: state/agent/<chainId>.sqlite beside config/.
 */
const KEY = Symbol.for("cagar.agent");
const shared = globalThis as Record<symbol, AgentService | undefined>;

export function agentFromEnv(env: NodeJS.ProcessEnv = process.env): AgentService {
  const existing = shared[KEY];
  if (existing) return existing;
  const { config, configUrl, net, deployment, publicClient } = context(env);
  const a = config.agent;
  const agent = signerFor(net, config.accounts.agent[net.addressSet], config.accounts.agent.env, env);
  const system = readFileSync(/* turbopackIgnore: true */ new URL(a.systemPromptFile, configUrl), "utf8");
  const dbPath = env.CAGAR_AGENT_DB?.trim();
  const file = dbPath ? resolve(dbPath) : fileURLToPath(new URL(`../state/agent/${deployment.chainId}.sqlite`, configUrl));
  const chain = viemAgentChain(publicClient, deployment);
  const key = env.HACKATHON_ANTHROPIC_KEY?.trim();
  const relayer = relayerFromEnv(env);
  const merchants = merchantApiFromEnv(env);
  const service = createAgentService({
    config,
    store: openRunStore(file),
    llm: key ? anthropicLlm(key, a.llmTimeoutMs) : undefined,
    system,
    agentAddress: agent.address,
    mandateOf: chain.mandateOf,
    toolsFor: (ctx) =>
      createTools({
        config, addressSet: net.addressSet, chainId: net.chainId, holdVault: deployment.holdVault, agent, chain, now: Date.now,
        book: (merchantId, holdId) => {
          const headers = new Headers(ctx.headers);
          headers.delete("x-cagar-hold");
          if (holdId) headers.set("x-cagar-hold", holdId);
          return merchants.book(merchantId, { headers, socketPeer: ctx.socketPeer });
        },
        relayAgentHold: (body) => relayer.handle("agent-hold", body, ctx),
      }),
  });
  shared[KEY] = service;
  return service;
}
