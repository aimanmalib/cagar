/**
 * Shared setup of the smoke runs on a local chain (anvil or fork) with a Cagar deployment: the real relayer
 * in-process against the real RPC, with its clock following the chain so earlier runs that moved anvil's time
 * forward do not matter. Local chains only, unless the caller passes `live: true` (the drill and the agent cycles on
 * Aevum testnet, ADR 0025): then the deployment defaults to the pinned addresses, nothing is minted, and `elapse`
 * waits for real chain time instead of moving it.
 */
import { parseArgs } from "node:util";
import { createTestClient, http, parseUnits, type Hash } from "viem";
import { signerFor } from "../../scripts/lib/accounts";
import { clientsFor, requireChain, topUpLocal } from "../../scripts/lib/chain";
import { deploymentFor, loadConfig, networkByName, readDeployment } from "../../scripts/lib/config";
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

/** How often a live run reads the chain's time while it waits. */
const LIVE_POLL_MS = 3000;

export async function smokeSetup(values: Omit<ReturnType<typeof smokeArgs>, "out">, opts: { live?: boolean } = {}) {
  const config = loadConfig();
  const configured = networkByName(config, values.network!);
  check(configured.local || opts.live === true, "smoke runs on local chains only");
  const net = values.rpc ? { ...configured, rpc: values.rpc } : configured;
  check(Boolean(values.deployment) || !net.local, "--deployment is required");
  const dep = values.deployment ? readDeployment(values.deployment) : deploymentFor(net);
  const { chain, publicClient, wallet } = clientsFor(net);
  await requireChain(publicClient, net);
  const set = net.addressSet;
  const relayerAccount = signerFor(net, config.accounts.relayer[set], config.accounts.relayer.env);
  const guest = signerFor(net, config.accounts.demoGuest[set], config.accounts.demoGuest.env);
  const amount = parseUnits(config.guestHold.amount, config.token.decimals);
  if (net.local) await topUpLocal(net, dep.tusd8, guest.address, amount * 2n, relayerAccount);

  let chainNowMs = Number((await publicClient.getBlock()).timestamp) * 1000;
  /** Local chains: the chain's time, which only moves when told to. Live chains: the wall clock. */
  const clock = () => (net.local ? chainNowMs : Date.now());
  const relayer = createRelayer({
    config,
    addressSet: set,
    deployment: dep,
    chain: viemChain(publicClient, wallet(relayerAccount), relayerAccount),
    demoGuest: guest,
    now: () => clock(),
  });
  const test = createTestClient({ chain, mode: "anvil", transport: http(net.rpc) });

  return {
    config,
    net,
    dep,
    publicClient,
    wallet,
    test,
    relayer,
    relayerAccount,
    guest,
    amount,
    ctx: { headers: new Headers({ "x-forwarded-for": "203.0.113.7" }) },
    /** The relayer's clock in milliseconds. */
    nowMs: clock,
    /** Move the chain's time forward and mine one block (live: wait until it has passed); the relayer's clock follows. */
    async elapse(seconds: number): Promise<void> {
      const target = clock() + seconds * 1000;
      if (net.local) {
        await test.increaseTime({ seconds });
        await test.mine({ blocks: 1 });
      } else {
        while (Number((await publicClient.getBlock()).timestamp) * 1000 < target) await new Promise((ok) => setTimeout(ok, LIVE_POLL_MS));
      }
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
