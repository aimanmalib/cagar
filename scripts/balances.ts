/**
 * Balance watch for the live demo (ADR 0044): reads the balances listed by `watchList` and prints one tab-separated
 * line per balance below its config/cagar.json `balanceWatch` threshold (`low <id> <message>`); nothing when all
 * are fine. deploy/monitor.sh turns each new line into one warning.
 *
 *   pnpm --filter @cagar/scripts balances --network aevum [--rpc url] [--deployment file.json] [--config file.json] [--json]
 *
 * Reads only public addresses; needs no key. Exits non-zero when the chain cannot be read.
 */
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { formatEther, formatUnits } from "viem";
import { balanceWatchProblems, lowBalances, lowLine, watchList } from "./lib/balance-watch";
import { clientsFor, requireChain } from "./lib/chain";
import { deploymentFor, loadConfig, networkByName, readDeployment } from "./lib/config";
import { erc20Abi } from "./lib/holds";

const { values } = parseArgs({
  options: {
    network: { type: "string", default: "aevum" },
    rpc: { type: "string" },
    deployment: { type: "string" },
    config: { type: "string" },
    json: { type: "boolean", default: false },
  },
});

async function main(): Promise<void> {
  const config = values.config ? loadConfig(pathToFileURL(resolve(values.config))) : loadConfig();
  const problems = balanceWatchProblems(config);
  if (problems.length > 0) throw new Error(`config balanceWatch is invalid:\n- ${problems.join("\n- ")}`);
  const configured = networkByName(config, values.network!);
  const net = values.rpc ? { ...configured, rpc: values.rpc } : configured;
  const token = values.deployment ? readDeployment(values.deployment).tusd8 : (net.tusd8 ?? deploymentFor(net).tusd8);
  const { publicClient } = clientsFor(net);
  await requireChain(publicClient, net);
  const readings = await Promise.all(
    watchList(config, net.addressSet).map(async (w) => ({
      ...w,
      balance:
        w.asset === "gas"
          ? await publicClient.getBalance({ address: w.address })
          : await publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [w.address] }),
    })),
  );
  const fmt = (asset: "gas" | "token", v: bigint) => (asset === "gas" ? formatEther(v) : formatUnits(v, config.token.decimals));
  if (values.json) {
    const rows = readings.map((r) => ({ id: r.id, address: r.address, balance: fmt(r.asset, r.balance), below: fmt(r.asset, r.below), low: r.balance < r.below }));
    console.log(JSON.stringify(rows, null, 2));
    return;
  }
  for (const r of lowBalances(readings)) console.log(lowLine(r, fmt));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
