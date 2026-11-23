/**
 * H5 and H6 (PRD §2, ADR 0026) on the live site. `measure.runs` holds, one every `measure.spacingSeconds`, each
 * signed once by the demo guest (EIP-3009, no gas) and sent to the site's public relayer, like "Use my wallet":
 * - H5: ms from sending the request until the site's /api/holds/<id> (what the receipt page reads) shows the hold;
 * - H6: s from the hold's expiry until the block holding the site's keeper releaseExpired.
 * Also checks that the guest sent no transaction (nonce and tQDAY unchanged) and got every hold back.
 *
 *   pnpm --filter @cagar/scripts measure-live [--network aevum] [--out file.json]
 *
 * Needs DEMO_GUEST_PRIVATE_KEY in .env. Prints addresses, hold ids, tx hashes and timings only (never keys).
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createCagarClient, holdIdOf, signGuestHold } from "@cagar/sdk";
import { parseUnits, toHex, type Address, type Hash, type Hex } from "viem";
import { signerFor } from "./lib/accounts";
import { clientsFor, requireChain } from "./lib/chain";
import { deploymentFor, loadConfig, merchantById, networkByName } from "./lib/config";
import { erc20Abi } from "./lib/holds";
import { measureConfig, timingVerdict, type TimingRun } from "./lib/measure";

const { values } = parseArgs({ options: { network: { type: "string", default: "aevum" }, out: { type: "string" } } });
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function main(): Promise<void> {
  const config = loadConfig();
  const m = measureConfig(config);
  const net = networkByName(config, values.network!);
  const dep = deploymentFor(net);
  const { publicClient } = clientsFor(net);
  await requireChain(publicClient, net);
  const guest = signerFor(net, config.accounts.demoGuest[net.addressSet], config.accounts.demoGuest.env);
  const relayer = config.accounts.relayer[net.addressSet].toLowerCase();
  const merchant = merchantById(config, m.merchant)[net.addressSet].merchant;
  const amount = parseUnits(m.amount, config.token.decimals);
  const client = createCagarClient({ baseUrl: m.baseUrl });
  const balance = (who: Address) => publicClient.readContract({ address: dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [who] });
  const before = {
    nonce: await publicClient.getTransactionCount({ address: guest.address }),
    gas: await publicClient.getBalance({ address: guest.address }),
    tusd8: await balance(guest.address),
  };
  if (before.tusd8 < amount * BigInt(m.runs)) throw new Error(`demo guest holds less than ${m.runs} × ${m.amount} ${config.token.symbol}`);

  async function poll<T>(what: string, timeoutS: number, everyMs: number, probe: () => Promise<T | undefined>): Promise<T> {
    const end = Date.now() + timeoutS * 1000;
    for (;;) {
      const v = await probe().catch(() => undefined);
      if (v !== undefined) return v;
      if (Date.now() > end) throw new Error(`timed out after ${timeoutS} s waiting for ${what}`);
      await sleep(everyMs);
    }
  }

  async function one(i: number): Promise<TimingRun & { authorizeHash: Hash; releaseHash: Hash; expiresAt: number }> {
    await sleep(i * m.spacingSeconds * 1000);
    const now = (await publicClient.getBlock()).timestamp;
    const expiresAt = now + BigInt(m.holdSeconds);
    const merchantRef = toHex(randomBytes(32));
    const signed = await signGuestHold(guest, {
      chainId: net.chainId, token: dep.tusd8, holdVault: dep.holdVault, merchant, merchantRef, amount, expiresAt,
      validBefore: now + BigInt(config.guestHold.signatureSeconds),
    });
    const t0 = Date.now();
    const sent = await client.authorize(signed.body);
    const relayedMs = Date.now() - t0;
    const holdId = holdIdOf(merchant, merchantRef);
    if (sent.holdId !== holdId) throw new Error(`run ${i}: relayer reported another hold id`);
    const events = (id: Hex) => client.holdEvents(id);
    await poll(`run ${i} to show in /api/holds`, m.visibleTimeoutSeconds, m.pollMs, async () =>
      (await events(holdId)).some((e) => e.kind === "HoldAuthorized") ? true : undefined,
    );
    const visibleMs = Date.now() - t0;
    const auth = await publicClient.waitForTransactionReceipt({ hash: sent.hash });
    if (auth.status !== "success" || auth.from.toLowerCase() !== relayer || auth.type !== "legacy") {
      throw new Error(`run ${i}: authorize ${sent.hash} is not a successful legacy relayer transaction`);
    }
    console.log(`run ${i}: hold ${holdId} (tx ${sent.hash}) relayed ${relayedMs} ms, visible ${visibleMs} ms`);
    const released = await poll(`run ${i} to be released by the keeper`, m.holdSeconds + m.releaseTimeoutSeconds, m.pollMs * 4, async () =>
      (await events(holdId)).find((e) => e.kind === "Released"),
    );
    if ((released.data as { expired?: boolean }).expired !== true) throw new Error(`run ${i}: release is not marked expired`);
    const releaseHash = released.txHash as Hash;
    const rel = await publicClient.getTransactionReceipt({ hash: releaseHash });
    if (rel.status !== "success" || rel.from.toLowerCase() !== relayer) throw new Error(`run ${i}: release ${releaseHash} not sent by the keeper`);
    const block = await publicClient.getBlock({ blockNumber: rel.blockNumber });
    const releaseLateSeconds = Number(block.timestamp - expiresAt);
    console.log(`run ${i}: released ${releaseLateSeconds} s after expiry (tx ${releaseHash})`);
    return { holdId, visibleMs, relayedMs, releaseLateSeconds, authorizeHash: sent.hash, releaseHash, expiresAt: Number(expiresAt) };
  }

  const runs = await Promise.all(Array.from({ length: m.runs }, (_, i) => one(i)));
  const after = {
    nonce: await publicClient.getTransactionCount({ address: guest.address }),
    gas: await publicClient.getBalance({ address: guest.address }),
    tusd8: await balance(guest.address),
  };
  const verdict = timingVerdict(runs, 10_000, 120);
  const result = {
    ok: verdict.visibleOk && verdict.releaseOk && after.nonce === before.nonce && after.gas === before.gas && after.tusd8 === before.tusd8,
    site: m.baseUrl, chainId: net.chainId, holdVault: dep.holdVault, guest: guest.address, merchant: m.merchant,
    amount: m.amount, holdSeconds: m.holdSeconds, keeperIntervalSeconds: config.keeper.intervalSeconds,
    guestSentNoTransaction: after.nonce === before.nonce && after.gas === before.gas,
    guestGotEverythingBack: after.tusd8 === before.tusd8,
    ...verdict,
    runs,
  };
  console.log(JSON.stringify(result, null, 2));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  if (!result.ok) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
