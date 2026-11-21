import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { MANDATE_ID, fakeDeps } from "./fixtures";
import { createCagarMcpServer } from "./server";
import { createMcpTools } from "./tools";

async function connected(deps = fakeDeps().deps) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createCagarMcpServer(createMcpTools(deps)).connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  return client;
}

const json = (r: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse((r.content as { text: string }[])[0]!.text) as Record<string, unknown>;

describe("MCP server", () => {
  it("lists exactly the three tools, with schemas that need a merchant or a hold id", async () => {
    const { tools } = await (await connected()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["hold_status", "mandate_info", "place_hold"]);
    const place = tools.find((t) => t.name === "place_hold")!;
    expect(place.inputSchema.required).toEqual(["merchantId"]);
    // No tool lets the model pick an amount, a payee or a duration.
    expect(Object.keys(place.inputSchema.properties ?? {}).sort()).toEqual(["mandateId", "merchantId"]);
    expect(tools.find((t) => t.name === "hold_status")!.annotations?.readOnlyHint).toBe(true);
  });

  it("places a hold and reads it back through the protocol", async () => {
    const client = await connected();
    const placed = await client.callTool({ name: "place_hold", arguments: { merchantId: "seri-pantai" } });
    expect(placed.isError).toBe(false);
    const holdId = json(placed).holdId as string;
    expect(placed.structuredContent).toMatchObject({ holdId, booked: true });
    const status = await client.callTool({ name: "hold_status", arguments: { holdId } });
    expect(json(status)).toMatchObject({ status: "open", mandateId: MANDATE_ID });
  });

  it("marks refusals as errors and keeps the contract's error name", async () => {
    const client = await connected(fakeDeps({ revert: "OverPerHoldCap" }).deps);
    const r = await client.callTool({ name: "place_hold", arguments: { merchantId: "seri-pantai" } });
    expect(r.isError).toBe(true);
    expect(json(r)).toMatchObject({ error: "reverted", revert: "OverPerHoldCap" });
    const bad = await client.callTool({ name: "hold_status", arguments: { holdId: "nope" } });
    expect(bad.isError).toBe(true);
  });

  it("the stdio binary names a missing variable on stderr, writes nothing to stdout and exits 1", () => {
    const bin = fileURLToPath(new URL("./bin.ts", import.meta.url));
    const key = `0x${"ab".repeat(32)}`;
    const r = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), bin], {
      env: { PATH: process.env.PATH, CAGAR_AGENT_KEY: key }, encoding: "utf8", timeout: 50_000,
    });
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("CAGAR_URL is not set");
    expect(r.stderr).not.toContain(key.slice(2));
  }, 60_000);
});
