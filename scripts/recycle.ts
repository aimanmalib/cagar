/**
 * Testnet recycling (PRD D17, ADR 0020): when the demo guest holds less than recycle.guestBelow, move what demo
 * merchants captured back to the guest, up to recycle.guestTarget. Each payout key signs an EIP-3009
 * transferWithAuthorization; the relayer submits it (merchants need no gas). At or above the threshold it does nothing.
 *
 *   pnpm --filter @cagar/scripts recycle --network aevum [--dry-run] [--rpc url] [--deployment file.json] [--out file.json]
 *
 * --below / --target override the config amounts (the gate uses them to force a run on a throwaway chain).
 * Prints addresses, amounts and tx hashes only (never keys). Exits non-zero on any mismatch.
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { formatUnits, parseSignature, parseUnits, toHex, type Address, type Hash } from "viem";
import { signerFor } from "./lib/accounts";
import { clientsFor, confirmed, requireChain } from "./lib/chain";
import { deploymentFor, loadConfig, networkByName, readDeployment } from "./lib/config";
import { erc20Abi, tusd8Domain } from "./lib/holds";
import { planRecycle, transferWithAuthorizationTypes } from "./lib/recycle";

const { values } = parseArgs({
  options: {
    network: { type: "string", default: "aevum" },
    rpc: { type: "string" },
    deployment: { type: "string" },
    out: { type: "string" },
    below: { type: "string" },
    target: { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
});

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`check failed: ${what}`);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const configured = networkByName(config, values.network!);
  const net = values.rpc ? { ...configured, rpc: values.rpc } : configured;
  // Only the token is needed: the configured tUSD8, else the deployment's (MockUSD8 on anvil).
  const token = values.deployment ? readDeployment(values.deployment).tusd8 : (net.tusd8 ?? deploymentFor(net).tusd8);
  const { publicClient, wallet } = clientsFor(net);
  await requireChain(publicClient, net);
  const set = net.addressSet;
  const decimals = config.token.decimals;
  const fmt = (v: bigint) => formatUnits(v, decimals);
  const balanceOf = (who: Address) =>
    publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] });

  const guest = config.accounts.demoGuest[set];
  const demo = config.merchants.filter((m) => m.demo);
  const merchants = await Promise.all(
    demo.map(async (m) => ({ id: m.id, payout: m[set].payout, balance: await balanceOf(m[set].payout) })),
  );
  const below = parseUnits(values.below ?? config.recycle.guestBelow, decimals);
  const target = parseUnits(values.target ?? config.recycle.guestTarget, decimals);
  const guestBefore = await balanceOf(guest);
  const plan = planRecycle(guestBefore, merchants, below, target);

  const txs: { merchant: string; from: Address; amount: string; hash: Hash }[] = [];
  if (!values["dry-run"] && plan.transfers.length > 0) {
    const relayer = signerFor(net, config.accounts.relayer[set], config.accounts.relayer.env);
    for (const t of plan.transfers) {
      const m = demo.find((x) => x.id === t.id)!;
      const payout = signerFor(net, t.from, `${m.env}_PRIVATE_KEY`);
      const now = (await publicClient.getBlock()).timestamp;
      const validBefore = now + BigInt(config.recycle.signatureSeconds);
      const nonce = toHex(randomBytes(32));
      const signature = await payout.signTypedData({
        domain: tusd8Domain(net.chainId, token),
        types: transferWithAuthorizationTypes,
        primaryType: "TransferWithAuthorization",
        message: { from: t.from, to: guest, value: t.amount, validAfter: 0n, validBefore, nonce },
      });
      const { r, s, v, yParity } = parseSignature(signature);
      const hash = await wallet(relayer).writeContract({
        address: token,
        abi: erc20Abi,
        functionName: "transferWithAuthorization",
        args: [t.from, guest, t.amount, 0n, validBefore, nonce, Number(v ?? BigInt(yParity + 27)), r, s],
        type: "legacy",
      });
      txs.push({ merchant: t.id, from: t.from, amount: fmt(t.amount), hash: await confirmed(publicClient, hash, "transferWithAuthorization") });
    }
    const moved = plan.transfers.reduce((acc, t) => acc + t.amount, 0n);
    check((await balanceOf(guest)) - guestBefore === moved, "guest received exactly the planned total");
    for (const t of plan.transfers) {
      const before = merchants.find((m) => m.id === t.id)!.balance;
      check(before - (await balanceOf(t.from)) === t.amount, `${t.id} payout paid exactly its planned amount`);
    }
  }

  const result = {
    network: values.network,
    chainId: net.chainId,
    guest,
    guestBefore: fmt(guestBefore),
    guestAfter: fmt(await balanceOf(guest)),
    below: fmt(below),
    target: fmt(target),
    needed: plan.needed,
    dryRun: values["dry-run"],
    planned: plan.transfers.map((t) => ({ merchant: t.id, from: t.from, amount: fmt(t.amount) })),
    shortfall: fmt(plan.shortfall),
    txs,
    ok: true,
  };
  console.log(JSON.stringify(result, null, 2));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
