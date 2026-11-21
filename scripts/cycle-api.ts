/**
 * Cycles (a) and (b) through the HTTP API (PRD G2, ADR 0010): the merchant's 402 quote, a gasless guest hold through
 * the relayer, the booking retried with X-Cagar-Hold, then (a) two itemized captures and a release, verified against
 * the indexer, or (b) expiry and the keeper's release. The SDK (packages/cagar-sdk) is the only client.
 *
 *   pnpm --filter @cagar/scripts cycle-api a b --network fork [--rpc url] [--deployment file.json] [--app url] [--out file.json]
 *
 * Without --app the server side (relayer, merchant API, indexer, keeper) runs in this process on 127.0.0.1, behind the
 * same routes as the web app. With --app the cycles run against that server (it must use the same chain and
 * deployment, with CAGAR_WORKER=on). Prints addresses, amounts and tx hashes only (never keys).
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createCagarClient } from "@cagar/sdk";
import { createTestClient, http, parseUnits } from "viem";
import { startLocalApi } from "../server/src/local-api";
import { signerFor } from "./lib/accounts";
import { cycleA, cycleB, type CycleEnv } from "./lib/api-cycles";
import { clientsFor, requireChain, topUpLocal } from "./lib/chain";
import { deploymentFor, loadConfig, merchantById, networkByName, readDeployment } from "./lib/config";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    network: { type: "string", default: "fork" },
    rpc: { type: "string" },
    deployment: { type: "string" },
    app: { type: "string" },
    out: { type: "string" },
  },
});

async function main(): Promise<void> {
  const cycles = positionals.length > 0 ? positionals : ["a", "b"];
  for (const c of cycles) if (c !== "a" && c !== "b") throw new Error(`unknown cycle "${c}" (a or b)`);
  const config = loadConfig();
  const configured = networkByName(config, values.network!);
  const net = values.rpc ? { ...configured, rpc: values.rpc } : configured;
  const dep = values.deployment ? readDeployment(values.deployment) : deploymentFor(net);
  const { chain, publicClient, wallet } = clientsFor(net);
  await requireChain(publicClient, net);
  const set = net.addressSet;
  const log = (line: string) => console.log(line);
  const guest = signerFor(net, config.accounts.demoGuest[set], config.accounts.demoGuest.env);
  const relayerAccount = signerFor(net, config.accounts.relayer[set], config.accounts.relayer.env);
  const merchant = merchantById(config, config.cycleA.merchant);
  const captureKey = signerFor(net, merchant[set].captureSigner, `${merchant.env}_CAPTURE_PRIVATE_KEY`);
  if (net.local) await topUpLocal(net, dep.tusd8, guest.address, parseUnits(config.cycleA.localGuestTopUp, config.token.decimals), relayerAccount);

  const local = values.app ? undefined : await startLocalApi({ config, net, deployment: dep, publicClient, wallet, log: () => {} });
  const test = net.local ? createTestClient({ chain, mode: "anvil", transport: http(net.rpc) }) : undefined;
  const chainTime = async () => (await publicClient.getBlock()).timestamp;
  const env: CycleEnv = {
    config, net, dep, publicClient, wallet, guest, captureKey,
    client: createCagarClient({ baseUrl: values.app ?? local!.url }),
    relayer: relayerAccount.address,
    tick: async () => void (await test?.mine({ blocks: 1 })),
    async passTime(t) {
      if (test) {
        const now = await chainTime();
        if (now <= t) await test.increaseTime({ seconds: Number(t - now) + 1 });
        await test.mine({ blocks: 1 });
      } else {
        while ((await chainTime()) <= t) await new Promise((ok) => setTimeout(ok, 5000));
      }
      await local?.syncClock();
    },
    log,
  };
  try {
    const results = [];
    for (const c of cycles) results.push(c === "a" ? await cycleA(env) : await cycleB(env));
    const result = {
      ok: true, network: values.network, chainId: net.chainId, holdVault: dep.holdVault, server: values.app ? "app" : "in-process",
      guest: guest.address, relayer: relayerAccount.address, merchant: { id: merchant.id, address: merchant[set].merchant }, cycles: results,
    };
    console.log(JSON.stringify(result, null, 2));
    if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  } finally {
    await local?.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
