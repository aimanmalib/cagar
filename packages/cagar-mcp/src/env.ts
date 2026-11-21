import { readFileSync } from "node:fs";
import { getAddress, isAddress, type Address, type Hex } from "viem";

/**
 * What the MCP server needs to run, from the environment and config/cagar.json (ADR 0018). The agent key is read
 * here and handed to viem; it is never printed. Errors name the variable, not its value.
 *   CAGAR_URL            the Cagar server (relayer + merchant 402 API), e.g. https://cagar.example
 *   CAGAR_RPC_URL        JSON-RPC of the chain the vault is on
 *   CAGAR_HOLD_VAULT     HoldVault address
 *   CAGAR_MANDATE_BOOK   MandateBook address
 *   CAGAR_AGENT_KEY      the agent's private key (the owner names this agent's address in the mandate)
 *   CAGAR_MANDATE_ID     optional default mandate for place_hold and mandate_info
 *   CAGAR_CONFIG         optional path to cagar.json (default: the repository's config/cagar.json)
 */
export interface McpEnv {
  url: string;
  rpcUrl: string;
  holdVault: Address;
  mandateBook: Address;
  agentKey: Hex;
  mandateId?: Hex;
  token: { symbol: string; decimals: number };
  requestSeconds: number;
  receiptTimeoutSeconds: number;
}

const CONFIG_URL = new URL("../../../config/cagar.json", import.meta.url);

function need(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

function url(env: NodeJS.ProcessEnv, name: string): string {
  const v = need(env, name);
  if (!/^https?:\/\/\S+$/.test(v)) throw new Error(`${name} must be an http(s) URL`);
  return v;
}

function address(env: NodeJS.ProcessEnv, name: string): Address {
  const v = need(env, name);
  if (!isAddress(v, { strict: false })) throw new Error(`${name} must be an address`);
  return getAddress(v);
}

function positive(v: unknown, name: string): number {
  if (!Number.isInteger(v) || (v as number) <= 0) throw new Error(`cagar.json ${name} must be a whole number above 0`);
  return v as number;
}

export function readMcpEnv(env: NodeJS.ProcessEnv = process.env): McpEnv {
  const config = JSON.parse(readFileSync(env.CAGAR_CONFIG?.trim() || CONFIG_URL, "utf8")) as {
    token: { symbol: string; decimals: number };
    mcp: { requestSeconds: unknown; receiptTimeoutSeconds: unknown };
  };
  const agentKey = need(env, "CAGAR_AGENT_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(agentKey)) throw new Error("CAGAR_AGENT_KEY must be a 32-byte hex private key");
  const mandateId = env.CAGAR_MANDATE_ID?.trim();
  if (mandateId && !/^0x[0-9a-fA-F]{64}$/.test(mandateId)) throw new Error("CAGAR_MANDATE_ID must be 32 bytes of hex");
  return {
    url: url(env, "CAGAR_URL"),
    rpcUrl: url(env, "CAGAR_RPC_URL"),
    holdVault: address(env, "CAGAR_HOLD_VAULT"),
    mandateBook: address(env, "CAGAR_MANDATE_BOOK"),
    agentKey: agentKey as Hex,
    ...(mandateId ? { mandateId: mandateId.toLowerCase() as Hex } : {}),
    token: config.token,
    requestSeconds: positive(config.mcp?.requestSeconds, "mcp.requestSeconds"),
    receiptTimeoutSeconds: positive(config.mcp?.receiptTimeoutSeconds, "mcp.receiptTimeoutSeconds"),
  };
}
