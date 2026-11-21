/**
 * Relayer smoke test on a local chain (anvil or fork) with a Cagar deployment. Runs the real relayer
 * in-process against the real RPC, as the API route does:
 *   1. "Use demo guest" hold → mined as a legacy transaction, hold Open, guest paid no gas.
 *   2. The same signed request again → replayed (same hash), nothing new sent.
 *   3. release-expired before expiry → refused with the contract error name, no transaction.
 *   4. After the hold expires (chain time moved forward) → release-expired returns the money to the guest.
 *
 *   pnpm --filter @cagar/server relay-smoke --network anvil --rpc url --deployment file.json [--out file.json]
 *
 * Prints addresses, amounts and tx hashes only. Exits non-zero on any mismatch.
 */
import { writeFileSync } from "node:fs";
import type { Hash, Hex } from "viem";
import { HoldStatus, erc20Abi, holdVaultAbi } from "../../scripts/lib/holds";
import { check, smokeArgs, smokeSetup } from "./smoke-lib";

const values = smokeArgs();

async function main(): Promise<void> {
  const { config, net, dep, publicClient, relayer, relayerAccount, guest, amount, ctx, elapse, mined } = await smokeSetup(values);
  const balance = () => publicClient.readContract({ address: dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [guest.address] });
  const holdOf = (holdId: Hex) => publicClient.readContract({ address: dep.holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] });

  const guestBefore = await balance();
  const guestGasBefore = await publicClient.getTransactionCount({ address: guest.address });
  const merchantId = config.cycleA.merchant;

  const held = await relayer.handle("demo-authorize", { merchantId }, ctx);
  check(held.status === 200, `demo hold accepted (${JSON.stringify(held.body)})`);
  const holdId = held.body.holdId as Hex;
  const holdHash = held.body.hash as Hash;
  await mined(holdHash, "demo hold");
  check((await holdOf(holdId)).status === HoldStatus.Open, "hold is open");
  check((await balance()) === guestBefore - amount, "guest balance went down by the hold amount");
  check((await publicClient.getTransactionCount({ address: guest.address })) === guestGasBefore, "guest sent no transaction");
  console.log(`hold ${holdId} opened by relayer tx ${holdHash}`);

  const early = await relayer.handle("release-expired", { holdId }, ctx);
  check(early.status === 422 && early.body.revert === "HoldNotExpired", `early release refused by name (${JSON.stringify(early.body)})`);
  console.log("early release-expired refused: HoldNotExpired (no transaction)");

  await elapse(config.guestHold.holdSeconds + 1);
  const released = await relayer.handle("release-expired", { holdId }, ctx);
  check(released.status === 200, `expired release accepted (${JSON.stringify(released.body)})`);
  const releaseHash = released.body.hash as Hash;
  await mined(releaseHash, "expired release");
  check((await holdOf(holdId)).status === HoldStatus.Closed, "hold is closed");
  check((await balance()) === guestBefore, "guest got the whole hold back");
  console.log(`hold released after expiry by relayer tx ${releaseHash}`);

  const replay = await relayer.handle("release-expired", { holdId }, ctx);
  check(replay.status === 200 && replay.body.replayed === true && replay.body.hash === releaseHash, "repeat release replays the first hash");
  console.log("repeated release-expired replayed the first hash (nothing sent)");

  const result = { ok: true, chainId: net.chainId, relayer: relayerAccount.address, guest: guest.address, holdId, holdHash, releaseHash };
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  console.log("relay smoke ok");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
