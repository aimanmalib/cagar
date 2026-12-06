import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { signRevoke } from "@cagar/sdk";
import { signerFor } from "../../../scripts/lib/accounts";
import { context, merchantApiFromEnv, relayerFromEnv } from "../env";
import { viemAgentChain } from "./chain";
import { createMandateDesk, type MandateDesk } from "./desk";
import { anthropicLlm } from "./llm";
import { signMandateWithPermit } from "./mandate";
import { scriptedDemoLlm } from "./scripted";
import type { Llm } from "./runner";
import { openRunStore } from "./runs";
import { createAgentService, type AgentService } from "./service";
import { createTools } from "./tools";

/**
 * The agent service from the environment (ADR 0015), once per process:
 * - HACKATHON_ANTHROPIC_KEY: the model key. Unset = replay only (the console still shows the last stored run).
 * - AGENT_PRIVATE_KEY: the agent key on non-local networks (local networks use anvil's public account).
 * - CAGAR_AGENT_DB: SQLite file of stored runs. Default: state/agent/<chainId>.sqlite beside config/.
 * - CAGAR_AGENT_LLM=scripted: a scripted model instead of the API (ADR 0016), for the browser suite. Local networks
 *   only; on any other network the agent refuses to start with it.
 */
const KEY = Symbol.for("cagar.agent");
const DESK = Symbol.for("cagar.mandate-desk");
const shared = globalThis as Record<symbol, AgentService | undefined>;
const desks = globalThis as Record<symbol, MandateDesk | undefined>;

function llmFrom(env: NodeJS.ProcessEnv, ctx: ReturnType<typeof context>): Llm | undefined {
  const a = ctx.config.agent;
  if (env.CAGAR_AGENT_LLM?.trim() === "scripted") {
    if (ctx.net.addressSet !== "local") throw new Error("CAGAR_AGENT_LLM=scripted is for local networks only");
    return scriptedDemoLlm(a.listings, ctx.config.merchants);
  }
  const key = env.HACKATHON_ANTHROPIC_KEY?.trim();
  return key ? anthropicLlm(key, a.llmTimeoutMs) : undefined;
}

export function agentFromEnv(env: NodeJS.ProcessEnv = process.env): AgentService {
  const existing = shared[KEY];
  if (existing) return existing;
  const ctx = context(env);
  const { config, configUrl, net, deployment, publicClient } = ctx;
  const a = config.agent;
  const agent = signerFor(net, config.accounts.agent[net.addressSet], config.accounts.agent.env, env);
  const system = readFileSync(/* turbopackIgnore: true */ new URL(a.systemPromptFile, configUrl), "utf8");
  const dbPath = env.CAGAR_AGENT_DB?.trim();
  const file = dbPath ? resolve(dbPath) : fileURLToPath(new URL(`../state/agent/${deployment.chainId}.sqlite`, configUrl));
  const chain = viemAgentChain(publicClient, deployment);
  const relayer = relayerFromEnv(env);
  const merchants = merchantApiFromEnv(env);
  const service = createAgentService({
    config,
    store: openRunStore(file),
    llm: llmFrom(env, ctx),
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

/** The console's mandate card (ADR 0016, 0043): the demo owner signs; the relayer registers and revokes. */
export function mandateDeskFromEnv(env: NodeJS.ProcessEnv = process.env): MandateDesk {
  const existing = desks[DESK];
  if (existing) return existing;
  const { config, net, deployment, publicClient } = context(env);
  const { demoOwner, agent } = config.accounts;
  const owner = signerFor(net, demoOwner[net.addressSet], demoOwner.env, env);
  const reads = viemAgentChain(publicClient, deployment);
  const relayer = relayerFromEnv(env);
  const desk = createMandateDesk({
    config,
    addressSet: net.addressSet,
    mandateBook: deployment.mandateBook,
    owner: owner.address,
    agent: agent[net.addressSet],
    signRegister: (m, deadline) => signMandateWithPermit(owner, m, { chainId: net.chainId, deployment, client: publicClient, deadline }),
    relayRegister: (body, ctx) => relayer.handle("permit-and-register", body, ctx),
    signRevoke: (mandateId, deadline) => signRevoke(owner, { chainId: net.chainId, mandateBook: deployment.mandateBook, mandateId, deadline }),
    relayRevoke: (body, ctx) => relayer.handle("revoke-with-sig", body, ctx),
    reads,
  });
  desks[DESK] = desk;
  return desk;
}
