/**
 * The judges' path end to end against the live site, once a day during judging (V3, ADR 0057), with the same calls
 * the pages make:
 *   1. guest   the merchant's 402 quote, a demo-guest hold signed here and sent through the relayer, the booking
 *              retried with X-Cagar-Hold (scripts/lib/api-cycles.ts cycle (a));
 *   2. host    two itemized captures (config cycleA.captures) and a release with the merchant's capture key;
 *   3. receipt both receipts verified against the Captured events' itemsHash from /api/holds, and /r/<hold> answers;
 *   4. agent   a new demo mandate through the relayer, then the agent with the guard off (compromised) asked for the
 *              console preset smoke.agentPreset, a merchant outside the mandate: the contract must refuse it.
 * After smoke.until it exits 0 and sends nothing. Exit 1 = a step failed; the result names it.
 *
 *   pnpm --filter @cagar/scripts exec tsx --env-file-if-exists=../.env judge-smoke.ts --app https://cagar.example.com
 *     [--network aevum] [--out file.json]
 * Needs the demo guest's and the cycleA merchant's capture key in .env (host only, never in the container). Prints
 * addresses, hold ids and tx hashes only.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createCagarClient } from "@cagar/sdk";
import type { Hash } from "viem";
import { signerFor } from "./lib/accounts";
import { cycleA, type CycleEnv } from "./lib/api-cycles";
import { clientsFor, requireChain } from "./lib/chain";
import { deploymentFor, loadConfig, merchantById, networkByName } from "./lib/config";
import { agentRefusedByContract, smokeConfig, smokeDue, type AgentAnswer } from "./lib/smoke";

const { values } = parseArgs({
  options: {
    app: { type: "string" },
    network: { type: "string", default: "aevum" },
    out: { type: "string" },
  },
});

const config = loadConfig();
const smoke = smokeConfig(config);
const en = JSON.parse(readFileSync(new URL("../locales/en.json", import.meta.url), "utf8"));
const result: Record<string, unknown> = { startedAt: new Date().toISOString(), app: values.app, steps: {} as Record<string, unknown> };
const steps = result.steps as Record<string, unknown>;

async function post<T>(base: string, path: string, body: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(new URL(path, base), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as T };
}

async function main(): Promise<void> {
  if (!smokeDue(smoke, new Date())) {
    result.skipped = `past smoke.until ${smoke.until}`;
    console.log(`skipped: past smoke.until ${smoke.until}, nothing sent`);
    return;
  }
  const base = values.app;
  if (!base) throw new Error("--app <live site URL> is required");
  const net = networkByName(config, values.network!);
  const dep = deploymentFor(net);
  const { publicClient, wallet } = clientsFor(net);
  await requireChain(publicClient, net);
  const set = net.addressSet;
  const merchant = merchantById(config, config.cycleA.merchant);
  const env: CycleEnv = {
    config, net, dep, publicClient, wallet,
    guest: signerFor(net, config.accounts.demoGuest[set], config.accounts.demoGuest.env),
    captureKey: signerFor(net, merchant[set].captureSigner, `${merchant.env}_CAPTURE_PRIVATE_KEY`),
    client: createCagarClient({ baseUrl: base }),
    relayer: config.accounts.relayer[set],
    tick: async () => {},
    passTime: async () => {},
    log: (line) => console.log(`  ${line}`),
  };

  const a = await cycleA(env);
  steps.guest = { holdId: a.holdId, authorized: a.authorized, tx: a.txs[0]?.hash };
  steps.host = { captured: a.captured, released: a.released, txs: a.txs.slice(1).map((t) => t.hash) };
  const receipt = await fetch(new URL(`/r/${a.holdId}`, base));
  if (receipt.status !== 200) throw new Error(`receipt page /r/${a.holdId} answered ${receipt.status}`);
  steps.receipt = { itemsHashes: a.receipts.map((r) => r.itemsHash), page: receipt.status };
  console.log(`guest + host + receipt: hold ${a.holdId}, captured ${a.captured}, released ${a.released}`);

  const created = await post<{ ok?: boolean; error?: string; hash?: Hash; mandateId?: `0x${string}` }>(base, "/api/agent/mandate", {});
  if (!created.body.ok || !created.body.hash || !created.body.mandateId) throw new Error(`creating the demo mandate answered ${created.status} ${created.body.error ?? ""}`);
  const mined = await publicClient.waitForTransactionReceipt({ hash: created.body.hash });
  if (mined.status !== "success") throw new Error(`the demo mandate transaction ${created.body.hash} reverted`);
  const preset = smoke.agentPreset;
  const task: string = en.agent.task.preset[preset].text;
  const ran = await post<AgentAnswer>(base, "/api/agent/run", { task, mandateId: created.body.mandateId, compromised: true, preset });
  const verdict = agentRefusedByContract(ran.body);
  steps.agent = { mandateId: created.body.mandateId, mandateTx: created.body.hash, runId: ran.body.run?.id, ...verdict };
  if (!verdict.ok) throw new Error(`agent: ${verdict.why}`);
  console.log(`agent: guard off, ${verdict.block} from the contract${verdict.txHash ? ` (tx ${verdict.txHash})` : ""}${verdict.replay ? `, recorded run (${verdict.replay})` : ""}`);
}

main()
  .then(() => void (result.ok = true))
  .catch((err: unknown) => {
    result.ok = false;
    result.error = (err instanceof Error ? err.message : String(err)).split("\n")[0];
    console.error(`judge smoke failed: ${result.error}`);
    process.exitCode = 1;
  })
  .finally(() => {
    result.finishedAt = new Date().toISOString();
    if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  });
