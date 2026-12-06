/**
 * Gas for the demo merchants' capture keys (ADR 0023, ADR 0044): a capture key below `balanceWatch.captureGasBelow`
 * gets tQDAY from the relayer up to `captureGasTarget`, and only while the relayer keeps `relayerGasBelow` after the
 * transfer. At or above the threshold it sends nothing (no traffic for its own sake, PRD D15).
 *
 *   pnpm --filter @cagar/scripts topup-gas --network aevum [--dry-run] [--rpc url] [--out file.json]
 *
 * --below / --target / --floor override the config amounts in tQDAY (the gate uses them on a throwaway chain).
 * Prints addresses, amounts and tx hashes only (never keys).
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { formatEther, parseEther, type Hash } from "viem";
import { signerFor } from "./lib/accounts";
import { balanceWatchProblems, planGasTopUp, watchConfig } from "./lib/balance-watch";
import { clientsFor, confirmed, requireChain } from "./lib/chain";
import { loadConfig, networkByName } from "./lib/config";

const TRANSFER_GAS = 21_000n;

const { values } = parseArgs({
  options: {
    network: { type: "string", default: "aevum" },
    rpc: { type: "string" },
    out: { type: "string" },
    below: { type: "string" },
    target: { type: "string" },
    floor: { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
});

async function main(): Promise<void> {
  const config = loadConfig();
  const problems = balanceWatchProblems(config);
  if (problems.length > 0) throw new Error(`config balanceWatch is invalid:\n- ${problems.join("\n- ")}`);
  const w = watchConfig(config);
  const configured = networkByName(config, values.network!);
  const net = values.rpc ? { ...configured, rpc: values.rpc } : configured;
  const { publicClient, wallet } = clientsFor(net);
  await requireChain(publicClient, net);
  const set = net.addressSet;
  const relayerAddress = config.accounts.relayer[set];
  const keys = await Promise.all(
    config.merchants
      .filter((m) => m.demo)
      .map(async (m) => ({ id: m.id, address: m[set].captureSigner, balance: await publicClient.getBalance({ address: m[set].captureSigner }) })),
  );
  const relayerBefore = await publicClient.getBalance({ address: relayerAddress });
  const gasPrice = await publicClient.getGasPrice();
  const plan = planGasTopUp(
    keys,
    relayerBefore,
    parseEther(values.below ?? w.captureGasBelow),
    parseEther(values.target ?? w.captureGasTarget),
    parseEther(values.floor ?? w.relayerGasBelow),
    TRANSFER_GAS * gasPrice,
  );

  const txs: { merchant: string; to: string; amount: string; hash: Hash }[] = [];
  if (!values["dry-run"] && plan.transfers.length > 0) {
    const relayer = signerFor(net, relayerAddress, config.accounts.relayer.env);
    for (const t of plan.transfers) {
      const hash = await wallet(relayer).sendTransaction({ to: t.to, value: t.amount, gas: TRANSFER_GAS, gasPrice, type: "legacy" });
      txs.push({ merchant: t.id, to: t.to, amount: formatEther(t.amount), hash: await confirmed(publicClient, hash, "gas top-up") });
    }
  }

  const result = {
    network: values.network,
    chainId: net.chainId,
    relayer: relayerAddress,
    relayerBefore: formatEther(relayerBefore),
    relayerAfter: formatEther(await publicClient.getBalance({ address: relayerAddress })),
    keys: keys.map((k) => ({ merchant: k.id, address: k.address, before: formatEther(k.balance) })),
    planned: plan.transfers.map((t) => ({ merchant: t.id, to: t.to, amount: formatEther(t.amount) })),
    skipped: plan.skipped,
    dryRun: values["dry-run"],
    txs,
    ok: plan.skipped.length === 0,
  };
  console.log(JSON.stringify(result, null, 2));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  if (!result.ok) process.exitCode = 2;
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
