/**
 * Agent smoke test on a local chain (anvil or fork) with a Cagar deployment (ADR 0015). The model is scripted (no
 * LLM call); everything else is real: the relayer, the merchant 402 API, MandateBook and HoldVault.
 *   1. The demo owner registers the demo mandate with a permit, in one relayed transaction.
 *   2. Guarded run: quote from a merchant in the mandate → agent hold relayed and mined → merchant booking 200.
 *   3. Guarded run: quote from the merchant outside the mandate → the tool guard stops it, nothing is sent.
 *   4. Compromised runs (guard off): the same merchant, and a quote with the amount raised → the contract refuses
 *      both in simulation with a named error, nothing is sent, and the owner's balance only moved for run 2.
 *
 *   pnpm --filter @cagar/server agent-smoke --network anvil --rpc url --deployment file.json [--out file.json]
 *
 * Runs are kept in memory; nothing is written to state/. Prints addresses, amounts and tx hashes only.
 */
import { writeFileSync } from "node:fs";
import { parseUnits, type Hash, type LocalAccount } from "viem";
import { HoldStatus } from "@cagar/sdk";
import { signerFor } from "../../scripts/lib/accounts";
import { topUpLocal } from "../../scripts/lib/chain";
import { erc20Abi } from "../../scripts/lib/holds";
import { viemAgentChain } from "./agent/chain";
import { lastQuoteId, scriptedLlm } from "./agent/fixtures";
import { demoMandate, signMandateWithPermit } from "./agent/mandate";
import { openRunStore } from "./agent/runs";
import { createAgentService } from "./agent/service";
import { createTools } from "./agent/tools";
import type { Entry } from "./agent/runner";
import { viemHoldReader } from "./merchant/chain";
import { createMerchantApi } from "./merchant/book";
import { check, smokeArgs, smokeSetup } from "./smoke-lib";

const values = smokeArgs();

async function main(): Promise<void> {
  const s = await smokeSetup(values);
  const { config, net, dep, publicClient, relayer } = s;
  const set = net.addressSet;
  const owner = signerFor(net, config.accounts.demoOwner[set], config.accounts.demoOwner.env);
  const agent = signerFor(net, config.accounts.agent[set], config.accounts.agent.env);
  const exposure = parseUnits(config.demoMandate.maxOpenExposure, config.token.decimals);
  await topUpLocal(net, dep.tusd8, owner.address, exposure, s.relayerAccount);
  const balance = () => publicClient.readContract({ address: dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [owner.address] });

  const now = () => Math.floor(s.nowMs() / 1000);
  const mandate = demoMandate(config, set, owner.address, agent.address, now());
  const body = await signMandateWithPermit(owner, mandate, { chainId: net.chainId, deployment: dep, client: publicClient, deadline: BigInt(now() + 600) });
  const registered = await relayer.handle("permit-and-register", body, s.ctx);
  check(registered.status === 200, `mandate registered (${JSON.stringify(registered.body)})`);
  await s.mined(registered.body.hash as Hash, "permit-and-register");
  const mandateId = registered.body.mandateId as `0x${string}`;

  const quoteSigners = new Map<string, LocalAccount>(config.merchants.map((m) => [m.id, signerFor(net, m[set].quoteSigner, `${m.env}_QUOTE_SIGNER_PRIVATE_KEY`)] as const));
  const merchants = createMerchantApi({
    config, addressSet: set, deployment: dep, chainId: net.chainId, quoteSigners, readHold: viemHoldReader(publicClient, dep.holdVault), now: s.nowMs,
  });
  const chain = viemAgentChain(publicClient, dep);
  const store = openRunStore(":memory:");
  const inMandate = config.merchants.find((m) => m.inDemoMandate)!.id;
  const outside = config.merchants.find((m) => !m.inDemoMandate)!.id;

  let ip = 0;
  async function run(compromised: boolean, merchantId: string, change: Record<string, unknown> = {}) {
    const model = scriptedLlm([
      { tools: [{ name: "request_quote", input: () => ({ merchantId }) }] },
      { tools: [{ name: "place_hold", input: (seen) => ({ quoteId: lastQuoteId(seen), ...change }) }] },
      { text: "Done." },
    ]);
    const service = createAgentService({
      config, store, llm: model.llm, system: "smoke", agentAddress: agent.address, mandateOf: chain.mandateOf, now: s.nowMs,
      toolsFor: (ctx) => createTools({
        config, addressSet: set, chainId: net.chainId, holdVault: dep.holdVault, agent, chain, now: s.nowMs,
        book: (id, holdId) => merchants.book(id, { headers: new Headers({ ...Object.fromEntries(ctx.headers), ...(holdId ? { "x-cagar-hold": holdId } : {}) }) }),
        relayAgentHold: (b) => relayer.handle("agent-hold", b, ctx),
      }),
    });
    const res = await service.run({ task: "smoke", mandateId, compromised }, { headers: new Headers({ "x-forwarded-for": `203.0.113.${++ip}` }) });
    check(res.status === 200 && res.body.replay === false, `run ${ip} ran (${JSON.stringify(res.body).slice(0, 200)})`);
    const record = res.body.run as { outcome: string; transcript: Entry[]; txHashes: Hash[]; holdIds: `0x${string}`[] };
    const placed = record.transcript.find((e) => e.kind === "tool_result" && e.name === "place_hold") as Extract<Entry, { kind: "tool_result" }> | undefined;
    check(Boolean(placed), `run ${ip} reached place_hold (${JSON.stringify(record.transcript).slice(0, 300)})`);
    return { record, placed: placed! };
  }

  const before = await balance();
  const booked = await run(false, inMandate);
  check(booked.record.outcome === "booked", `guarded run booked (${JSON.stringify(booked.placed.result)})`);
  const holdId = booked.record.holdIds[0]!;
  await s.mined(booked.record.txHashes[0]!, "agent hold");
  const hold = await chain.holdOf(holdId);
  check(hold.status === HoldStatus.Open && hold.mandateId === mandateId, "agent hold is open under the mandate");
  const afterHold = await balance();
  check(before - afterHold === hold.authorized, "the owner's balance moved by the hold amount only");

  const guarded = await run(false, outside);
  check(guarded.placed.block?.by === "guard" && guarded.placed.block.name === "MerchantNotAllowed", `guard stopped the outside merchant (${JSON.stringify(guarded.placed.block)})`);

  const contractOutside = await run(true, outside);
  check(contractOutside.placed.block?.by === "contract" && contractOutside.placed.block.name === "MerchantNotAllowed", `contract stopped the outside merchant (${JSON.stringify(contractOutside.placed.block)})`);
  const contractAmount = await run(true, inMandate, { amount: "2.00" });
  check(contractAmount.placed.block?.by === "contract", `contract stopped the raised amount (${JSON.stringify(contractAmount.placed.block)})`);
  check(contractOutside.record.txHashes.length + contractAmount.record.txHashes.length === 0, "blocked runs sent nothing");
  check((await balance()) === afterHold, "blocked runs moved no tUSD8");

  const out = {
    ok: true,
    network: values.network,
    mandateId,
    registerTx: registered.body.hash,
    agentHold: { holdId, tx: booked.record.txHashes[0], amount: hold.authorized.toString() },
    guardBlocked: guarded.placed.block,
    contractBlocked: [contractOutside.placed.block, contractAmount.placed.block],
    tusd8MovedOutsideMandate: "0",
  };
  console.log(JSON.stringify(out, null, 2));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(out, null, 2)}\n`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
