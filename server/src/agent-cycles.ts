/**
 * Agent cycles (c) and (d) of PRD H2 (ADR 0025), on a local chain or on Aevum testnet:
 *   (c) the demo owner registers a fresh demo mandate with a permit (one relayed transaction); the agent, given
 *       config `agentCycles.task`, asks the merchant for a quote and places the hold with the tool guard on; the
 *       merchant's capture key captures the listed items and releases the rest.
 *   (d) under the same mandate the agent signs a hold request for a merchant outside it. Instead of the relayer
 *       (which simulates first and never sends a failing call), this script sends it from the relayer key with a
 *       fixed gas limit, so the contract's refusal is a mined transaction with status 0. The error name is read by
 *       replaying the call on the state before that block, and must match the simulation done before sending.
 *
 *   pnpm --filter @cagar/server agent-cycles --network aevum [--llm real|scripted] [--out file.json]
 *   pnpm --filter @cagar/server agent-cycles --network anvil --rpc url --deployment file.json --llm scripted
 *
 * Prints addresses, amounts and tx hashes only (never keys).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { formatUnits, keccak256, parseUnits, toHex, type Hash, type Hex, type LocalAccount } from "viem";
import { HoldStatus, holdVaultAbi, itemsHash, quoteFromJson, signAgentHold, type QuoteOffer } from "@cagar/sdk";
import { signerFor } from "../../scripts/lib/accounts";
import { topUpLocal } from "../../scripts/lib/chain";
import { CONFIG_URL, captureItemById, merchantById } from "../../scripts/lib/config";
import { erc20Abi } from "../../scripts/lib/holds";
import { viemAgentChain } from "./agent/chain";
import { anthropicLlm } from "./agent/llm";
import { demoMandate, signMandateWithPermit } from "./agent/mandate";
import { runAgent, type Llm } from "./agent/runner";
import { scriptedDemoLlm } from "./agent/scripted";
import { createTools, type RunState } from "./agent/tools";
import { releaseOpenHolds } from "./drill/release";
import { viemHoldReader } from "./merchant/chain";
import { createMerchantApi } from "./merchant/book";
import { revertName } from "./relayer/errors";
import { check, smokeSetup } from "./smoke-lib";

const { values } = parseArgs({
  options: {
    network: { type: "string", default: "aevum" },
    rpc: { type: "string" },
    deployment: { type: "string" },
    out: { type: "string" },
    llm: { type: "string", default: "real" },
  },
});

async function main(): Promise<void> {
  const s = await smokeSetup(values, { live: true });
  const { config, net, dep, publicClient, relayer } = s;
  const set = net.addressSet;
  const ac = config.agentCycles;
  const fmt = (v: bigint) => formatUnits(v, config.token.decimals);
  const now = () => Math.floor(s.nowMs() / 1000);
  const headers = (holdId?: Hex) => new Headers({ "x-forwarded-for": "203.0.113.50", ...(holdId ? { "x-cagar-hold": holdId } : {}) });
  const balanceOf = (a: `0x${string}`) => publicClient.readContract({ address: dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [a] });

  let llm: Llm;
  if (values.llm === "scripted") llm = scriptedDemoLlm(config.agent.listings, config.merchants);
  else {
    const key = process.env.HACKATHON_ANTHROPIC_KEY?.trim();
    check(Boolean(key), "HACKATHON_ANTHROPIC_KEY is set (or pass --llm scripted)");
    llm = anthropicLlm(key!, config.agent.llmTimeoutMs);
  }
  const system = readFileSync(new URL(config.agent.systemPromptFile, CONFIG_URL), "utf8");

  const owner = signerFor(net, config.accounts.demoOwner[set], config.accounts.demoOwner.env);
  const agent = signerFor(net, config.accounts.agent[set], config.accounts.agent.env);
  const merchant = merchantById(config, ac.merchant);
  const keys = merchant[set];
  const captureKey = signerFor(net, keys.captureSigner, `${merchant.env}_CAPTURE_PRIVATE_KEY`);
  const holdAmount = parseUnits(config.guestHold.amount, config.token.decimals);
  if (net.local) await topUpLocal(net, dep.tusd8, owner.address, holdAmount, s.relayerAccount);
  else check((await balanceOf(owner.address)) >= holdAmount, `the demo owner holds at least ${config.guestHold.amount} tUSD8 (ADR 0025)`);

  // Mandate: permit + register in one relayed transaction; the owner pays no gas.
  const salt = keccak256(toHex(`cagar agent cycles ${now()} ${Math.random()}`));
  const mandate = demoMandate(config, set, owner.address, agent.address, now(), salt);
  const body = await signMandateWithPermit(owner, mandate, { chainId: net.chainId, deployment: dep, client: publicClient, deadline: BigInt(now() + 600) });
  const registered = await relayer.handle("permit-and-register", body, { headers: headers() });
  check(registered.status === 200, `mandate registered (${JSON.stringify(registered.body)})`);
  const registerTx = registered.body.hash as Hash;
  await s.mined(registerTx, "permit-and-register");
  const mandateId = registered.body.mandateId as Hex;
  console.error(`mandate ${mandateId} registered (tx ${registerTx})`);

  const quoteSigners = new Map<string, LocalAccount>(config.merchants.map((m) => [m.id, signerFor(net, m[set].quoteSigner, `${m.env}_QUOTE_SIGNER_PRIVATE_KEY`)] as const));
  const merchants = createMerchantApi({
    config, addressSet: set, deployment: dep, chainId: net.chainId, quoteSigners, readHold: viemHoldReader(publicClient, dep.holdVault), now: s.nowMs,
  });
  const chain = viemAgentChain(publicClient, dep);
  const tools = createTools({
    config, addressSet: set, chainId: net.chainId, holdVault: dep.holdVault, agent, chain, now: s.nowMs,
    relayAgentHold: (b) => relayer.handle("agent-hold", b, { headers: headers() }),
    book: (id, holdId) => merchants.book(id, { headers: headers(holdId) }),
  });

  // (c) the agent places the hold (guard on), the merchant captures the items and releases the rest.
  const ownerBefore = await balanceOf(owner.address);
  const payoutBefore = await balanceOf(keys.payout);
  const state: RunState = { mandateId, mandate, compromised: false, quotes: new Map() };
  const run = await runAgent({ llm, tools, agent: config.agent, system, task: ac.task, state });
  const holds = run.transcript.flatMap((e) => (e.kind === "tool_result" && e.ok && e.holdId && e.txHash ? [{ holdId: e.holdId, tx: e.txHash }] : []));
  check(holds.length === 1, `the agent placed exactly one hold (outcome ${run.outcome}, ${holds.length} holds)`);
  const { holdId, tx: holdTx } = holds[0]!;
  await s.mined(holdTx, "agent hold");
  const opened = await chain.holdOf(holdId);
  check(opened.mandateId === mandateId && opened.merchant.toLowerCase() === keys.merchant.toLowerCase(), "the hold is open under the mandate at the cycle's merchant");

  const items = ac.captures.map((id) => {
    const it = captureItemById(config, id);
    return { label: it.label.en, amount: parseUnits(it.amount, config.token.decimals) };
  });
  const captured = items.reduce((t, it) => t + it.amount, 0n);
  const captureWallet = s.wallet(captureKey);
  const captureTx = await captureWallet.writeContract({
    address: dep.holdVault, abi: holdVaultAbi, functionName: "capture", args: [holdId, captured, itemsHash(items)], chain: captureWallet.chain, type: "legacy",
  });
  check((await publicClient.waitForTransactionReceipt({ hash: captureTx })).status === "success", "capture succeeded");
  const [released] = await releaseOpenHolds({ config, net, publicClient, wallet: s.wallet, holdVault: dep.holdVault, holdIds: [holdId] });
  check(Boolean(released?.tx), `the rest was released (${released?.note})`);
  const closed = await chain.holdOf(holdId);
  check(closed.status === HoldStatus.Closed && closed.captured === captured, "hold closed with the captured total");
  check(ownerBefore - (await balanceOf(owner.address)) === captured, "the owner paid exactly the captured total");
  check((await balanceOf(keys.payout)) - payoutBefore === captured, "the merchant's payout received exactly the captured total");
  console.error(`cycle (c): hold ${holdId} ${fmt(opened.authorized)}, captured ${fmt(captured)}, released ${fmt(opened.authorized - captured)}`);

  // (d) a hold request for a merchant outside the mandate, mined on purpose so the revert has a transaction hash.
  const offer = await merchants.book(ac.outsideMerchant, { headers: headers() });
  check(offer.status === 402, `${ac.outsideMerchant} answered with a quote (${offer.status})`);
  const o = offer.body as unknown as QuoteOffer;
  const quote = quoteFromJson(o.quote);
  const requestDeadline = BigInt(now() + config.agent.requestSeconds);
  const signed = await signAgentHold(agent, { chainId: net.chainId, holdVault: dep.holdVault, mandateId, quote, quoteSig: o.quoteSig, requestDeadline });
  const call = {
    address: dep.holdVault, abi: holdVaultAbi, functionName: "authorizeByAgent",
    args: [mandateId, quote, o.quoteSig, requestDeadline, signed.body.agentSig], account: s.relayerAccount,
  } as const;
  const expected = await publicClient.simulateContract(call).then(() => undefined, revertName);
  check(expected === "MerchantNotAllowed", `simulation refuses the outside merchant with MerchantNotAllowed (got ${expected})`);
  const ownerBeforeD = await balanceOf(owner.address);
  const relayerWallet = s.wallet(s.relayerAccount);
  const revertTx = await relayerWallet.writeContract({ ...call, chain: relayerWallet.chain, type: "legacy", gas: BigInt(ac.revertGas), gasPrice: await publicClient.getGasPrice() });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: revertTx });
  check(receipt.status === "reverted", `the outside-merchant hold request was mined and reverted (status ${receipt.status})`);
  const replayed = await publicClient.simulateContract({ ...call, blockNumber: receipt.blockNumber - 1n }).then(() => undefined, revertName);
  check(replayed === expected, `replaying the mined call gives the same error (${replayed})`);
  check((await chain.holdOf(signed.holdId)).status === HoldStatus.None, "no hold was opened");
  check((await balanceOf(owner.address)) === ownerBeforeD, "no tUSD8 moved");
  console.error(`cycle (d): ${expected} in tx ${revertTx} (gas ${receipt.gasUsed})`);

  const out = {
    ok: true,
    network: values.network,
    chainId: net.chainId,
    model: values.llm === "scripted" ? "scripted" : config.agent.model,
    usage: run.usage,
    mandate: { mandateId, owner: owner.address, agent: agent.address, registerTx },
    c: {
      merchant: merchant.id, holdId, outcome: run.outcome, authorized: fmt(opened.authorized), captured: fmt(captured), released: fmt(opened.authorized - captured),
      items: items.map((it) => ({ label: it.label, amount: fmt(it.amount) })), itemsHash: itemsHash(items),
      txs: [{ step: "agent hold (relayer)", hash: holdTx }, { step: "capture", hash: captureTx }, { step: "release", hash: released!.tx! }],
    },
    d: { merchant: ac.outsideMerchant, tx: revertTx, status: receipt.status, gasUsed: receipt.gasUsed.toString(), gasLimit: ac.revertGas, error: expected, block: receipt.blockNumber.toString() },
  };
  console.log(JSON.stringify(out, null, 2));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(out, null, 2)}\n`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
