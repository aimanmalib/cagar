#!/usr/bin/env -S node --import tsx
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCagarClient } from "@cagar/sdk";
import { createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { viemMcpChain } from "./chain";
import { readMcpEnv } from "./env";
import { createCagarMcpServer } from "./server";
import { createMcpTools } from "./tools";

/**
 * Cagar MCP server over stdio (ADR 0018). stdout carries the protocol only; anything else goes to stderr.
 *   CAGAR_URL=… CAGAR_RPC_URL=… CAGAR_HOLD_VAULT=… CAGAR_MANDATE_BOOK=… CAGAR_AGENT_KEY=… pnpm --filter @cagar/mcp start
 */
async function main(): Promise<void> {
  const env = readMcpEnv();
  const client = createPublicClient({ transport: http(env.rpcUrl) });
  const chainId = await client.getChainId();
  const agent = privateKeyToAccount(env.agentKey);
  const tools = createMcpTools({
    api: createCagarClient({ baseUrl: env.url }),
    chain: viemMcpChain(client, { chainId, holdVault: env.holdVault, mandateBook: env.mandateBook, receiptTimeoutMs: env.receiptTimeoutSeconds * 1000 }),
    agent,
    defaultMandateId: env.mandateId,
    token: env.token,
    requestSeconds: env.requestSeconds,
  });
  await createCagarMcpServer(tools).connect(new StdioServerTransport());
  console.error(`cagar-mcp: agent ${agent.address}, chain ${chainId}, vault ${env.holdVault}`);
}

main().catch((e) => {
  console.error(`cagar-mcp: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
