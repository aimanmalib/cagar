/**
 * Cycle (a): a guest authorizes a hold with one gasless EIP-3009 signature (the relayer submits it), the merchant
 * captures twice with itemized receipts, then releases the rest back to the guest. Every step is checked on chain.
 *
 *   pnpm --filter @cagar/scripts cycle-a --network fork [--rpc url] [--deployment file.json] [--out file.json]
 *
 * Prints addresses, amounts and tx hashes only (never keys). Exits non-zero on any mismatch.
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { formatUnits, parseSignature, parseUnits, toHex, type Hash, type Hex } from "viem";
import { signerFor } from "./lib/accounts";
import { clientsFor, confirmed, requireChain, topUpLocal } from "./lib/chain";
import { captureItemById, deploymentFor, loadConfig, merchantById, networkByName, readDeployment } from "./lib/config";
import {
  HoldStatus,
  authorizationNonce,
  erc20Abi,
  holdIdOf,
  holdVaultAbi,
  itemsHash,
  receiveWithAuthorizationTypes,
  tusd8Domain,
} from "./lib/holds";

const { values } = parseArgs({
  options: {
    network: { type: "string", default: "fork" },
    rpc: { type: "string" },
    deployment: { type: "string" },
    out: { type: "string" },
  },
});

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`check failed: ${what}`);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const configured = networkByName(config, values.network!);
  const net = values.rpc ? { ...configured, rpc: values.rpc } : configured;
  const dep = values.deployment ? readDeployment(values.deployment) : deploymentFor(net);
  const { publicClient, wallet } = clientsFor(net);
  await requireChain(publicClient, net);
  const set = net.addressSet;
  const decimals = config.token.decimals;
  const fmt = (v: bigint) => formatUnits(v, decimals);

  const merchant = merchantById(config, config.cycleA.merchant);
  const keys = merchant[set];
  const guest = signerFor(net, config.accounts.demoGuest[set], config.accounts.demoGuest.env);
  const relayer = signerFor(net, config.accounts.relayer[set], config.accounts.relayer.env);
  const captureKey = signerFor(net, keys.captureSigner, `${merchant.env}_CAPTURE_PRIVATE_KEY`);
  const amount = parseUnits(config.guestHold.amount, decimals);
  const balanceOf = (who: Hex) =>
    publicClient.readContract({ address: dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [who] });

  if (net.local) {
    const topUp = parseUnits(config.cycleA.localGuestTopUp, decimals);
    if (await topUpLocal(net, dep.tusd8, guest.address, topUp, relayer)) console.log(`topped up guest to ${fmt(topUp)}`);
  }
  const guestBefore = await balanceOf(guest.address);
  const payoutBefore = await balanceOf(keys.payout);
  check(guestBefore >= amount, `guest ${guest.address} holds ${fmt(guestBefore)}, needs ${fmt(amount)}`);

  // 1. Guest signs; relayer submits (the guest pays no gas).
  const now = (await publicClient.getBlock()).timestamp;
  const merchantRef = toHex(randomBytes(32));
  const holdId = holdIdOf(keys.merchant, merchantRef);
  const expiresAt = now + BigInt(config.guestHold.holdSeconds);
  const nonce = authorizationNonce(holdId, guest.address, amount, expiresAt);
  const onChainNonce = await publicClient.readContract({
    address: dep.holdVault,
    abi: holdVaultAbi,
    functionName: "authorizationNonce",
    args: [holdId, guest.address, amount, expiresAt],
  });
  check(onChainNonce === nonce, "script nonce equals HoldVault.authorizationNonce");
  const validBefore = now + BigInt(config.guestHold.signatureSeconds);
  const signature = await guest.signTypedData({
    domain: tusd8Domain(net.chainId, dep.tusd8),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization",
    message: { from: guest.address, to: dep.holdVault, value: amount, validAfter: 0n, validBefore, nonce },
  });
  const { r, s, v, yParity } = parseSignature(signature);
  const terms = { merchant: keys.merchant, merchantRef, payer: guest.address, amount, expiresAt };
  const txs: { step: string; hash: Hash }[] = [];
  const authorizeHash = await wallet(relayer).writeContract({
    address: dep.holdVault,
    abi: holdVaultAbi,
    functionName: "authorizeWithReceive",
    args: [terms, 0n, validBefore, Number(v ?? BigInt(yParity + 27)), r, s],
    type: "legacy",
  });
  txs.push({ step: "authorize", hash: await confirmed(publicClient, authorizeHash, "authorizeWithReceive") });

  // 2. Merchant captures each receipt in turn.
  const receipts = config.cycleA.captures.map((ids) =>
    ids.map((id) => {
      const it = captureItemById(config, id);
      return { label: it.label.en, amount: parseUnits(it.amount, decimals) };
    }),
  );
  let captured = 0n;
  for (const [i, items] of receipts.entries()) {
    const sum = items.reduce((acc, it) => acc + it.amount, 0n);
    const hash = await wallet(captureKey).writeContract({
      address: dep.holdVault,
      abi: holdVaultAbi,
      functionName: "capture",
      args: [holdId, sum, itemsHash(items)],
      type: "legacy",
    });
    txs.push({ step: `capture ${i + 1}: ${items.map((it) => it.label).join(", ")}`, hash: await confirmed(publicClient, hash, "capture") });
    captured += sum;
  }

  // 3. Merchant releases the rest to the guest.
  const remainingBefore = await publicClient.readContract({
    address: dep.holdVault,
    abi: holdVaultAbi,
    functionName: "remaining",
    args: [holdId],
  });
  check(remainingBefore === amount - captured, "remaining = authorized - captured before release");
  const releaseHash = await wallet(captureKey).writeContract({
    address: dep.holdVault,
    abi: holdVaultAbi,
    functionName: "release",
    args: [holdId],
    type: "legacy",
  });
  txs.push({ step: "release", hash: await confirmed(publicClient, releaseHash, "release") });

  // 4. Final state: the hold is closed, money moved exactly as receipted.
  const hold = await publicClient.readContract({ address: dep.holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] });
  const guestAfter = await balanceOf(guest.address);
  const payoutAfter = await balanceOf(keys.payout);
  check(hold.status === HoldStatus.Closed, "hold is closed");
  check(hold.authorized === amount, "authorized = hold amount");
  check(hold.captured === captured, "captured = sum of receipts");
  check(hold.released === amount - captured, "released = the rest");
  check(guestBefore - guestAfter === captured, "guest paid exactly the captured total");
  check(payoutAfter - payoutBefore === captured, "merchant payout received exactly the captured total");
  check((await balanceOf(dep.holdVault)) === 0n || !net.local, "vault holds nothing after the cycle (fresh local deployment)");

  const result = {
    cycle: "a",
    network: values.network,
    chainId: net.chainId,
    holdVault: dep.holdVault,
    merchant: { id: merchant.id, address: keys.merchant, payout: keys.payout },
    guest: guest.address,
    holdId,
    authorized: fmt(amount),
    captured: fmt(captured),
    released: fmt(hold.released),
    receipts: receipts.map((items) => ({ items: items.map((it) => ({ label: it.label, amount: fmt(it.amount) })), itemsHash: itemsHash(items) })),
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
