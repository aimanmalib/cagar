/**
 * MCP smoke test on a local chain (anvil or fork) with a Cagar deployment (ADR 0018). Everything is real: the Cagar
 * server on 127.0.0.1 (relayer + merchant 402 API), MandateBook and HoldVault, and the MCP server binary over stdio,
 * driven by the official MCP client.
 *   1. The demo owner registers a mandate for the agent through the relayer (permit + mandate, one transaction).
 *   2. mandate_info: the mandate names this server's agent and nothing is held yet.
 *   3. place_hold with a merchant in the mandate: hold relayed (legacy, paid by the relayer), mined, booked.
 *   4. hold_status reads it back open; the owner's balance moved by the hold amount only.
 *   5. place_hold with the merchant outside the mandate: refused with the contract's MerchantNotAllowed, nothing sent.
 *
 *   pnpm --filter @cagar/server mcp-smoke --network anvil --rpc url --deployment file.json [--out file.json]
 *
 * Local chains only (the agent key handed to the MCP process is anvil's public test key). Prints addresses,
 * amounts and tx hashes only.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { keccak256, parseUnits, toHex, type Hash, type HDAccount } from "viem";
import { createCagarClient } from "@cagar/sdk";
import { signerFor } from "../../scripts/lib/accounts";
import { clientsFor, topUpLocal } from "../../scripts/lib/chain";
import { erc20Abi } from "../../scripts/lib/holds";
import { demoMandate, signMandateWithPermit } from "./agent/mandate";
import { startLocalApi } from "./local-api";
import { check, smokeArgs, smokeSetup } from "./smoke-lib";

const values = smokeArgs();
const MCP_BIN = fileURLToPath(new URL("../../packages/cagar-mcp/src/bin.ts", import.meta.url));

async function main(): Promise<void> {
  const s = await smokeSetup(values);
  const { config, net, dep, publicClient } = s;
  const set = net.addressSet;
  const owner = signerFor(net, config.accounts.demoOwner[set], config.accounts.demoOwner.env);
  const agent = signerFor(net, config.accounts.agent[set], config.accounts.agent.env) as HDAccount;
  const exposure = parseUnits(config.demoMandate.maxOpenExposure, config.token.decimals);
  await topUpLocal(net, dep.tusd8, owner.address, exposure, s.relayerAccount);
  const balance = () => publicClient.readContract({ address: dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [owner.address] });

  const api = await startLocalApi({ config, net, deployment: dep, publicClient, wallet: clientsFor(net).wallet });
  let mcp: Client | undefined;
  try {
    const now = Number((await publicClient.getBlock()).timestamp);
    const mandate = demoMandate(config, set, owner.address, agent.address, now, keccak256(toHex(`cagar mcp smoke ${owner.address} ${now}`)));
    const body = await signMandateWithPermit(owner, mandate, { chainId: net.chainId, deployment: dep, client: publicClient, deadline: BigInt(now + 600) });
    const registered = await createCagarClient({ baseUrl: api.url }).registerMandate(body);
    await s.mined(registered.hash, "permit-and-register");
    const mandateId = registered.mandateId!;

    const agentKey = toHex(agent.getHdKey().privateKey!);
    mcp = new Client({ name: "cagar-mcp-smoke", version: "0" });
    await mcp.connect(new StdioClientTransport({
      command: process.execPath,
      args: ["--import", import.meta.resolve("tsx"), MCP_BIN],
      env: {
        PATH: process.env.PATH ?? "", CAGAR_URL: api.url, CAGAR_RPC_URL: net.rpc, CAGAR_HOLD_VAULT: dep.holdVault,
        CAGAR_MANDATE_BOOK: dep.mandateBook, CAGAR_AGENT_KEY: agentKey, CAGAR_MANDATE_ID: mandateId,
      },
      stderr: "ignore",
    }));
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await mcp!.callTool({ name, arguments: args });
      return { isError: r.isError === true, body: r.structuredContent as Record<string, unknown> };
    };

    const tools = (await mcp.listTools()).tools.map((t) => t.name).sort();
    check(tools.join() === "hold_status,mandate_info,place_hold", `three tools listed (${tools.join()})`);
    const info = await call("mandate_info", {});
    check(!info.isError && info.body.agentIsThisServer === true && info.body.revoked === false, `mandate_info (${JSON.stringify(info.body)})`);

    const inMandate = config.merchants.find((m) => m.inDemoMandate)!.id;
    const outside = config.merchants.find((m) => !m.inDemoMandate)!.id;
    const before = await balance();
    const placed = await call("place_hold", { merchantId: inMandate });
    check(!placed.isError && placed.body.booked === true, `place_hold booked (${JSON.stringify(placed.body)})`);
    await s.mined(placed.body.txHash as Hash, "agent hold");
    const status = await call("hold_status", { holdId: placed.body.holdId });
    check(!status.isError && status.body.status === "open" && status.body.mandateId === mandateId, `hold_status open (${JSON.stringify(status.body)})`);
    const afterHold = await balance();
    const held = parseUnits(String(placed.body.amount).split(" ")[0]!, config.token.decimals);
    check(before - afterHold === held, "the owner's balance moved by the hold amount only");

    const blocked = await call("place_hold", { merchantId: outside });
    check(blocked.isError && blocked.body.revert === "MerchantNotAllowed", `outside merchant refused by the contract (${JSON.stringify(blocked.body)})`);
    check((await balance()) === afterHold, "the refused hold moved no tUSD8");
    const after = await call("mandate_info", {});
    check(after.body.openExposure === placed.body.amount, `exposure equals the one hold (${JSON.stringify(after.body)})`);

    const out = {
      ok: true,
      network: values.network,
      tools,
      mandateId,
      registerTx: registered.hash,
      hold: { holdId: placed.body.holdId, tx: placed.body.txHash, amount: placed.body.amount, booked: placed.body.booked },
      contractBlocked: { merchantId: outside, revert: blocked.body.revert },
      tusd8MovedOutsideMandate: "0",
    };
    console.log(JSON.stringify(out, null, 2));
    if (values.out) writeFileSync(values.out, `${JSON.stringify(out, null, 2)}\n`);
  } finally {
    await mcp?.close();
    await api.close();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
