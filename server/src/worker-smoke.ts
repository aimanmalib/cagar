/**
 * Indexer + keeper smoke test on a local chain (anvil or fork) with a Cagar deployment (ADR 0009):
 *   1. "Use demo guest" hold through the relayer → after `confirmations` blocks the indexer lists it as open.
 *   2. Keeper round before expiry → nothing sent.
 *   3. Chain time moves past expiry → the keeper releases it through the relayer (legacy tx, relayer pays gas).
 *   4. The indexer shows it closed with an expired release; the activity feed and counts include it.
 *   5. Another keeper round → nothing sent (idempotent).
 *
 *   pnpm --filter @cagar/server worker-smoke --network anvil --rpc url --deployment file.json [--out file.json]
 *
 * The store is in memory; nothing is written to state/. Prints addresses, amounts and tx hashes only.
 */
import { writeFileSync } from "node:fs";
import type { Hash, Hex } from "viem";
import { erc20Abi } from "../../scripts/lib/holds";
import { createIndexer, viemIndexerChain } from "./indexer/indexer";
import { openStore } from "./indexer/store";
import { createKeeper } from "./keeper/keeper";
import { check, smokeArgs, smokeSetup } from "./smoke-lib";

const values = smokeArgs();

async function main(): Promise<void> {
  const s = await smokeSetup(values);
  const { config, dep, publicClient, relayer, guest } = s;
  const store = openStore(":memory:", `${dep.chainId}:${dep.holdVault.toLowerCase()}`);
  const indexer = createIndexer({
    store,
    chain: viemIndexerChain(publicClient, [dep.holdVault, dep.mandateBook]),
    startBlock: dep.startBlock,
    config: config.indexer,
  });
  const alerts: string[] = [];
  const keeper = createKeeper({
    store,
    release: (holdId) => relayer.releaseExpired(holdId),
    chainTime: async () => Number((await publicClient.getBlock()).timestamp),
    alertAfterFailures: config.keeper.alertAfterFailures,
    alert: async (m) => void alerts.push(m),
  });
  const confirm = async () => {
    await s.test.mine({ blocks: config.indexer.confirmations });
    return indexer.poll();
  };
  const isOpen = (holdId: Hex) => store.openHolds().some((h) => h.holdId === holdId);
  const balance = () => publicClient.readContract({ address: dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [guest.address] });

  // Index (confirmed) whatever earlier runs left and release anything they left expired, so this run starts clean.
  await confirm();
  await keeper.run();
  await confirm();
  const before = store.counts();

  const held = await relayer.handle("demo-authorize", { merchantId: config.cycleA.merchant }, s.ctx);
  check(held.status === 200, `demo hold accepted (${JSON.stringify(held.body)})`);
  const holdId = held.body.holdId as Hex;
  const holdHash = held.body.hash as Hash;
  await s.mined(holdHash, "demo hold");
  const guestAfterHold = await balance();
  const polled = await confirm();
  check(isOpen(holdId), `indexer lists the hold as open after ${config.indexer.confirmations} confirmations`);
  check(store.counts().holds === before.holds + 1, "hold count went up by one");
  console.log(`hold ${holdId} indexed at block ${polled.indexed} (tx ${holdHash})`);

  const early = await keeper.run();
  check(early.released.length === 0 && early.failed.length === 0, "keeper sends nothing before expiry");

  await s.elapse(config.guestHold.holdSeconds + 1);
  const round = await keeper.run();
  const mine = round.released.find((r) => r.holdId === holdId);
  check(mine !== undefined && !mine.replayed && round.failed.length === 0, `keeper released the hold (${JSON.stringify(round)})`);
  const releaseHash = mine!.hash as Hash;
  await s.mined(releaseHash, "keeper release");
  check((await balance()) === guestAfterHold + s.amount, "guest got the whole hold back");

  await confirm();
  check(!isOpen(holdId), "indexer shows the hold closed");
  const events = store.holdEvents(holdId);
  check(events.map((e) => e.kind).join() === "HoldAuthorized,Released", `hold events (${events.map((e) => e.kind).join()})`);
  check(events[1]!.data.expired === true && events[1]!.txHash === releaseHash, "release is marked expired with the keeper's tx");
  const counts = store.counts();
  check(counts.releasedOnExpiry === before.releasedOnExpiry + 1, "expired-release count went up by one");
  check(store.recent(config.indexer.activityLimit)[0]?.txHash === releaseHash, "activity feed starts with the release");
  console.log(`keeper released ${holdId} after expiry (tx ${releaseHash})`);

  const again = await keeper.run();
  check(again.released.length === 0 && again.failed.length === 0 && alerts.length === 0, "next keeper round sends nothing");
  console.log("next keeper round sent nothing");

  const result = { ok: true, chainId: dep.chainId, holdId, holdHash, releaseHash, counts };
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  console.log("worker smoke ok");
  store.close();
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
