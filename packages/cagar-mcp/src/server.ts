import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { McpTools, ToolResult } from "./tools";

export const SERVER_NAME = "cagar";
export const SERVER_VERSION = "1.0.1";

const hex32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "32 bytes of hex");

/** A tool result as MCP content: the JSON as text for any client, the same object as structured content, isError on refusals. */
function content(r: ToolResult) {
  const body = r.ok ? r.result : { error: r.error, message: r.message, ...(r.revert ? { revert: r.revert } : {}) };
  return { content: [{ type: "text" as const, text: JSON.stringify(body, null, 2) }], structuredContent: body, isError: !r.ok };
}

/** The MCP server with the three Cagar tools (ADR 0018). Connect it to a transport (stdio in bin.ts, in memory in tests). */
export function createCagarMcpServer(tools: McpTools): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  server.registerTool(
    "place_hold",
    {
      title: "Place a deposit hold",
      description:
        "Book with a registered merchant by placing its deposit hold under the owner's mandate. The merchant answers with a signed quote " +
        "(amount, hold time); the hold is placed for exactly that quote, gas paid by the relayer, then the booking is confirmed. " +
        "The money stays the owner's until the merchant charges an itemised amount; the rest returns at expiry. " +
        "Refusals name the contract error, e.g. MerchantNotAllowed or OverPerHoldCap.",
      inputSchema: {
        merchantId: z.string().min(1).max(64).describe("Merchant id, e.g. seri-pantai"),
        mandateId: hex32.optional().describe("Mandate to hold under; defaults to the server's mandate"),
      },
      annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => content(await tools.placeHold(args)),
  );

  server.registerTool(
    "hold_status",
    {
      title: "Read a hold",
      description: "Read a hold from the vault: open or closed, amount held, charged, returned, what is left, and when it expires.",
      inputSchema: { holdId: hex32.describe("Hold id returned by place_hold") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => content(await tools.holdStatus(args)),
  );

  server.registerTool(
    "mandate_info",
    {
      title: "Read the mandate",
      description:
        "Read the owner's mandate for this agent: per-hold cap, total open cap and how much is held now, longest hold, " +
        "allowed merchants, end date, and whether the owner revoked it.",
      inputSchema: { mandateId: hex32.optional().describe("Defaults to the server's mandate") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => content(await tools.mandateInfo(args)),
  );

  return server;
}
