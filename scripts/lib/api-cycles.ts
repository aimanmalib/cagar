import {
  HoldStatus,
  holdIdOf,
  holdVaultAbi,
  itemsHash,
  quoteHashOf,
  recoverQuoteSigner,
  signGuestHold,
  verifyReceipt,
  authorizationNonce,
  type CagarClient,
  type ReceiptItem,
} from "@cagar/sdk";
import { formatUnits, parseUnits, type Address, type Hash, type Hex, type LocalAccount, type PublicClient, type WalletClient } from "viem";
import { captureItemById, merchantById, type CagarConfig, type Deployment, type NetworkConfig } from "./config";
import { erc20Abi } from "./holds";

/**
 * Cycles (a) and (b) through the HTTP API (PRD G2, ADR 0010). Every hold starts with the merchant's 402 quote and
 * ends with a booking retried with X-Cagar-Hold; the guest only signs, the relayer pays gas. Chain state, balances
 * and the indexer's view (read back over HTTP) are all checked.
 */
export interface CycleEnv {
  config: CagarConfig;
  net: NetworkConfig;
  dep: Deployment;
  client: CagarClient;
  publicClient: PublicClient;
  wallet: (a: LocalAccount) => WalletClient;
  guest: LocalAccount;
  captureKey: LocalAccount;
  relayer: Address;
  /** Make progress on the chain while waiting (local: mine a block; live: nothing). */
  tick: () => Promise<void>;
  /** Move chain time past `t` (local: jump; live: wait). */
  passTime: (t: bigint) => Promise<void>;
  log: (line: string) => void;
}

export function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`check failed: ${what}`);
}

async function waitFor<T>(e: CycleEnv, what: string, timeoutMs: number, probe: () => Promise<T | undefined>): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await probe().catch(() => undefined);
    if (v !== undefined) return v;
    if (Date.now() > end) throw new Error(`timed out after ${timeoutMs / 1000} s waiting for ${what}`);
    await e.tick();
    await new Promise((ok) => setTimeout(ok, 1000));
  }
}

const balanceOf = (e: CycleEnv, who: Address) =>
  e.publicClient.readContract({ address: e.dep.tusd8, abi: erc20Abi, functionName: "balanceOf", args: [who] });
const holdOf = (e: CycleEnv, holdId: Hex) =>
  e.publicClient.readContract({ address: e.dep.holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] });

/** The relayer's transaction must succeed, be legacy (F§10) and be paid by the relayer, not the guest. */
async function relayed(e: CycleEnv, hash: Hash, what: string): Promise<Hash> {
  const r = await e.publicClient.waitForTransactionReceipt({ hash });
  check(r.status === "success", `${what} succeeded`);
  check(r.type === "legacy", `${what} is a legacy transaction`);
  check(r.from.toLowerCase() === e.relayer.toLowerCase(), `${what} was paid by the relayer`);
  return hash;
}

/** 402 → guest signature → relayer → booking with X-Cagar-Hold. Cross-checks the SDK against the contract. */
async function quotedHold(e: CycleEnv, merchantId: string) {
  const keys = merchantById(e.config, merchantId)[e.net.addressSet];
  const offer = await e.client.requestQuote(merchantId);
  const q = offer.parsed;
  check(offer.vault === e.dep.holdVault && offer.chainId === e.net.chainId, "402 names this vault and chain");
  check(q.merchant === keys.merchant, "quote is for the merchant asked");
  check((await recoverQuoteSigner(e.net.chainId, e.dep.holdVault, q, offer.quoteSig)) === keys.quoteSigner, "quote signed by the merchant's quoteSigner");
  const onChain = (fn: "quoteHashOf" | "holdIdOf", args: readonly unknown[]) =>
    e.publicClient.readContract({ address: e.dep.holdVault, abi: holdVaultAbi, functionName: fn, args } as never) as Promise<Hex>;
  check((await onChain("quoteHashOf", [q])) === quoteHashOf(q), "SDK quoteHashOf = HoldVault.quoteHashOf");
  const holdId = holdIdOf(q.merchant, q.merchantRef);
  check((await onChain("holdIdOf", [q.merchant, q.merchantRef])) === holdId, "SDK holdIdOf = HoldVault.holdIdOf");

  const now = (await e.publicClient.getBlock()).timestamp;
  const expiresAt = now + q.holdSeconds;
  const nonce = await e.publicClient.readContract({
    address: e.dep.holdVault, abi: holdVaultAbi, functionName: "authorizationNonce", args: [holdId, e.guest.address, q.amount, expiresAt],
  });
  check(nonce === authorizationNonce(holdId, e.guest.address, q.amount, expiresAt), "SDK authorizationNonce = HoldVault.authorizationNonce");
  const signed = await signGuestHold(e.guest, {
    chainId: e.net.chainId, token: e.dep.tusd8, holdVault: e.dep.holdVault, merchant: q.merchant, merchantRef: q.merchantRef,
    amount: q.amount, expiresAt, validBefore: now + BigInt(e.config.guestHold.signatureSeconds),
  });
  const sent = await e.client.authorize(signed.body);
  check(sent.holdId === holdId, "relayer reports the quoted hold id");
  const authorizeHash = await relayed(e, sent.hash, "authorize");
  const booking = await e.client.book(merchantId, holdId);
  check(booking.holdId === holdId && booking.payer === e.guest.address && BigInt(booking.authorized) === q.amount, "booking confirms the hold");
  e.log(`402 quote → hold ${holdId} (tx ${authorizeHash}) → booked`);
  return { holdId, amount: q.amount, expiresAt, authorizeHash };
}

/** The booking route must refuse a closed hold with a fresh 402. */
async function refusedAfterClose(e: CycleEnv, merchantId: string, holdId: Hex): Promise<void> {
  const err = await e.client.book(merchantId, holdId).then(() => undefined, (x: unknown) => x as { status?: number; body?: Record<string, unknown> });
  check(err?.status === 402 && err.body?.reason === "closed" && typeof err.body?.quoteSig === "string", "closed hold gets a fresh 402");
}

const timeoutMs = (e: CycleEnv) => (e.config.keeper.intervalSeconds + e.config.indexer.pollSeconds * 10 + 60) * 1000;

/** (a) quote → hold → booked → two itemized captures → release; receipts verified from the indexer over HTTP. */
export async function cycleA(e: CycleEnv) {
  const fmt = (v: bigint) => formatUnits(v, e.config.token.decimals);
  const merchantId = e.config.cycleA.merchant;
  const keys = merchantById(e.config, merchantId)[e.net.addressSet];
  const guestBefore = await balanceOf(e, e.guest.address);
  const payoutBefore = await balanceOf(e, keys.payout);
  const { holdId, amount, authorizeHash } = await quotedHold(e, merchantId);
  const txs: { step: string; hash: Hash }[] = [{ step: "authorize (relayer)", hash: authorizeHash }];

  const receipts: ReceiptItem[][] = e.config.cycleA.captures.map((ids) =>
    ids.map((id) => {
      const it = captureItemById(e.config, id);
      return { label: it.label.en, amount: parseUnits(it.amount, e.config.token.decimals) };
    }),
  );
  const merchant = e.wallet(e.captureKey);
  const write = async (functionName: "capture" | "release", args: readonly unknown[], step: string) => {
    const hash = await merchant.writeContract({ address: e.dep.holdVault, abi: holdVaultAbi, functionName, args, type: "legacy" } as never);
    check((await e.publicClient.waitForTransactionReceipt({ hash })).status === "success", `${step} succeeded`);
    txs.push({ step, hash });
  };
  for (const [i, items] of receipts.entries()) {
    const sum = items.reduce((s, it) => s + it.amount, 0n);
    await write("capture", [holdId, sum, itemsHash(items)], `capture ${i + 1}: ${items.map((it) => it.label).join(", ")}`);
  }
  await write("release", [holdId], "release");
  const captured = receipts.flat().reduce((s, it) => s + it.amount, 0n);

  const hold = await holdOf(e, holdId);
  check(hold.status === HoldStatus.Closed && hold.captured === captured && hold.released === amount - captured, "hold closed as receipted");
  check(guestBefore - (await balanceOf(e, e.guest.address)) === captured, "guest paid exactly the captured total");
  check((await balanceOf(e, keys.payout)) - payoutBefore === captured, "merchant payout received exactly the captured total");

  const events = await waitFor(e, "the indexer to show the release", timeoutMs(e), async () => {
    const ev = await e.client.holdEvents(holdId);
    return ev.some((x) => x.kind === "Released") ? ev : undefined;
  });
  const capturedEvents = events.filter((x) => x.kind === "Captured");
  check(events.map((x) => x.kind).join() === ["HoldAuthorized", ...receipts.map(() => "Captured"), "Released"].join(), "indexed events in order");
  receipts.forEach((items, i) => {
    const ev = capturedEvents[i]!;
    const r = verifyReceipt(items, { itemsHash: (ev.data as { itemsHash: Hex }).itemsHash, amount: BigInt(ev.amount as string) });
    check(r.ok, `receipt ${i + 1} matches its Captured event (${JSON.stringify(r, (_, v) => (typeof v === "bigint" ? v.toString() : v))})`);
  });
  await refusedAfterClose(e, merchantId, holdId);
  e.log(`cycle (a): captured ${fmt(captured)}, released ${fmt(amount - captured)}, receipts verified from /api/holds`);
  return {
    cycle: "a", holdId, authorized: fmt(amount), captured: fmt(captured), released: fmt(amount - captured),
    receipts: receipts.map((items) => ({ items: items.map((it) => ({ label: it.label, amount: fmt(it.amount) })), itemsHash: itemsHash(items) })),
    txs,
  };
}

/** (b) quote → hold → booked → expiry → the app's keeper returns everything (seen over HTTP). */
export async function cycleB(e: CycleEnv) {
  const merchantId = e.config.cycleA.merchant;
  const guestBefore = await balanceOf(e, e.guest.address);
  const { holdId, amount, expiresAt, authorizeHash } = await quotedHold(e, merchantId);
  await e.passTime(expiresAt);
  const release = await waitFor(e, "the keeper to release the expired hold", timeoutMs(e), async () => {
    const ev = await e.client.holdEvents(holdId);
    return ev.find((x) => x.kind === "Released");
  });
  check((release.data as { expired?: boolean }).expired === true, "release is marked expired");
  const releaseHash = await relayed(e, release.txHash as Hash, "keeper release");
  check((await balanceOf(e, e.guest.address)) === guestBefore, "guest got the whole hold back");
  check((await holdOf(e, holdId)).released === amount, "released = authorized");
  await refusedAfterClose(e, merchantId, holdId);
  e.log(`cycle (b): hold ${holdId} expired and the keeper returned it (tx ${releaseHash})`);
  return { cycle: "b", holdId, authorized: formatUnits(amount, e.config.token.decimals), txs: [{ step: "authorize (relayer)", hash: authorizeHash }, { step: "releaseExpired (keeper)", hash: releaseHash }] };
}
