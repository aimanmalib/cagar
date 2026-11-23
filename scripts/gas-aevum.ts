/**
 * H4 (PRD §2, ADR 0026): gas per contract function, measured from real transactions. Reads every log HoldVault and
 * MandateBook emitted since the deployment block (in chunks the public RPC accepts), fetches each transaction and its
 * receipt, names the function from the calldata and prints min / median / max gas per function. Failed transactions
 * emit no logs, so pass their hashes as arguments to count them (reported apart, not in the medians).
 *
 *   pnpm --filter @cagar/scripts gas-aevum [--network aevum] [--out file.json] [failedTxHash ...]
 *
 * Read-only: sends nothing and needs no key.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { holdVaultAbi, mandateBookAbi } from "@cagar/sdk";
import { formatEther, type Hash } from "viem";
import { clientsFor, requireChain } from "./lib/chain";
import { deploymentFor, loadConfig, networkByName } from "./lib/config";
import { functionOf, gasByFunction, type GasRow } from "./lib/measure";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { network: { type: "string", default: "aevum" }, out: { type: "string" } },
});

async function main(): Promise<void> {
  const config = loadConfig();
  const net = networkByName(config, values.network!);
  const dep = deploymentFor(net);
  const { publicClient } = clientsFor(net);
  await requireChain(publicClient, net);
  const head = await publicClient.getBlockNumber();
  const step = BigInt(config.indexer.chunkBlocks);
  const hashes = new Set<Hash>(positionals as Hash[]);
  for (let from = BigInt(dep.startBlock); from <= head; from += step) {
    const to = from + step - 1n < head ? from + step - 1n : head;
    const logs = await publicClient.getLogs({ address: [dep.holdVault, dep.mandateBook], fromBlock: from, toBlock: to });
    for (const l of logs) hashes.add(l.transactionHash);
  }
  const abis = [
    { contract: "HoldVault", abi: holdVaultAbi },
    { contract: "MandateBook", abi: mandateBookAbi },
  ];
  const rows: (GasRow & { hash: Hash; feeWei: bigint })[] = [];
  for (const hash of hashes) {
    const [tx, receipt] = await Promise.all([publicClient.getTransaction({ hash }), publicClient.getTransactionReceipt({ hash })]);
    const fn = functionOf(abis, tx.input) ?? `other (${tx.input.slice(0, 10)})`;
    rows.push({ fn, hash, gasUsed: Number(receipt.gasUsed), ok: receipt.status === "success", feeWei: receipt.gasUsed * receipt.effectiveGasPrice });
  }
  const prices = new Set(rows.map((r) => (r.gasUsed === 0 ? "" : formatEther(r.feeWei / BigInt(r.gasUsed), "gwei"))));
  const result = {
    network: values.network, chainId: net.chainId, fromBlock: dep.startBlock, toBlock: Number(head),
    transactions: rows.length, gasPriceGwei: [...prices].filter(Boolean),
    totalFeeTQDAY: formatEther(rows.reduce((s, r) => s + r.feeWei, 0n)),
    byFunction: gasByFunction(rows),
    failed: rows.filter((r) => !r.ok).map((r) => ({ fn: r.fn, hash: r.hash, gasUsed: r.gasUsed })),
  };
  console.log(JSON.stringify(result, null, 2));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
