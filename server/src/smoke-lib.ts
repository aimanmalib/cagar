/**
 * Shared setup of the smoke runs on a local chain (anvil or fork) with a Cagar deployment: the real relayer
 * in-process against the real RPC, with its clock following the chain so earlier runs that moved anvil's time
 * forward do not matter. Local chains only.
 */
import { parseArgs } from "node:util";
import { createTestClient, http, parseUnits, type Hash } from "viem";
import { signerFor } from "../../scripts/lib/accounts";
import { clientsFor, requireChain, topUpLocal } from "../../scripts/lib/chain";
import { loadConfig, networkByName, readDeployment } from "../../scripts/lib/config";
import { viemChain } from "./relayer/chain";
import { createRelayer } from "./relayer/relayer";

export function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`check failed: ${what}`);
}

export function smokeArgs() {
  return parseArgs({
    options: { network: { type: "string", default: "anvil" }, rpc: { type: "string" }, deployment: { type: "string" }, out: { type: "string" } },
  }).values;
}

export async function smokeSetup(values: ReturnType<typeof smokeArgs>) {
  const config = loadConfig();
  const configured = networkByName(config, values.network!);
  check(configured.local, "smoke runs on local chains only");
  const net = values.rpc ? { ...configured, rpc: values.rpc } : configured;
  check(Boolean(values.deployment), "--deployment is required");
  const dep = readDeployment(values.deployment!);
  const { chain, publicClient, wallet } = clientsFor(net);
  await requireChain(publicClient, net);
  const set = net.addressSet;
  const relayerAccount = signerFor(net, config.accounts.relayer[set], config.accounts.relayer.env);
  const guest = signerFor(net, config.accounts.demoGuest[set], config.accounts.demoGuest.env);
  const amount = parseUnits(config.guestHold.amount, config.token.decimals);
  await topUpLocal(net, dep.tusd8, guest.address, amount * 2n, relayerAccount);

  let chainNowMs = Number((await publicClient.getBlock()).timestamp) * 1000;
  const relayer = createRelayer({
    config,
    addressSet: set,
    deployment: dep,
    chain: viemChain(publicClient, wallet(relayerAccount), relayerAccount),
    demoGuest: guest,
    now: () => chainNowMs,
  });
  const test = createTestClient({ chain, mode: "anvil", transport: http(net.rpc) });

  return {
    config,
    net,
    dep,
    publicClient,
    test,
    relayer,
    relayerAccount,
    guest,
    amount,
    ctx: { headers: new Headers({ "x-forwarded-for": "203.0.113.7" }) },
    /** The chain's time in milliseconds (the relayer's clock). */
    nowMs: () => chainNowMs,
    /** Move the chain's time forward and mine one block; the relayer's clock follows. */
    async elapse(seconds: number): Promise<void> {
      await test.increaseTime({ seconds });
      await test.mine({ blocks: 1 });
      chainNowMs = Number((await publicClient.getBlock()).timestamp) * 1000;
    },
    /** Wait for a relayed transaction: it must succeed, be legacy and be paid by the relayer. */
    async mined(hash: Hash, what: string) {
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      check(receipt.status === "success", `${what} succeeded`);
      check(receipt.type === "legacy", `${what} is a legacy transaction (got ${receipt.type})`);
      check(receipt.from.toLowerCase() === relayerAccount.address.toLowerCase(), `${what} was paid by the relayer`);
      return receipt;
    },
  };
}
