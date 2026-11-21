import { getAddress, isAddress, isHex, parseAbi, type Address, type Hash, type Hex, type PublicClient } from "viem";
import { HoldStatus, holdVaultAbi, merchantRegistryAbi } from "@cagar/sdk";
import type { CagarConfig } from "../../../scripts/lib/config";

/**
 * Read-only chain views for the checkout and receipt pages (ADR 0012): the payee check against MerchantRegistry,
 * the live state of one hold, the status of a transaction and a tUSD8 balance. The browser asks the server, so it
 * never needs to reach the RPC itself, and no key is involved.
 */
export interface ChainReader {
  merchantOf(merchant: Address): Promise<{ displayName: string; payout: Address; active: boolean }>;
  holdOf(holdId: Hex): Promise<{
    payer: Address;
    expiresAt: bigint;
    merchant: Address;
    status: number;
    authorized: bigint;
    captured: bigint;
    released: bigint;
    mandateId: Hex;
  }>;
  /** null = not mined yet (or unknown). */
  receipt(hash: Hash): Promise<{ status: "success" | "reverted"; blockNumber: bigint } | null>;
  balanceOf(account: Address): Promise<bigint>;
}

const balanceAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const ZERO = /^0x0+$/;

export function viemChainReader(client: PublicClient, c: { merchantRegistry: Address; holdVault: Address; tusd8: Address }): ChainReader {
  return {
    async merchantOf(merchant) {
      const m = await client.readContract({ address: c.merchantRegistry, abi: merchantRegistryAbi, functionName: "merchantOf", args: [merchant] });
      return { displayName: m.displayName, payout: m.payout, active: m.active };
    },
    holdOf: (holdId) => client.readContract({ address: c.holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] }),
    async receipt(hash) {
      try {
        const r = await client.getTransactionReceipt({ hash });
        return { status: r.status, blockNumber: r.blockNumber };
      } catch (e) {
        if (e instanceof Error && e.name === "TransactionReceiptNotFoundError") return null;
        throw e;
      }
    },
    balanceOf: (account) => client.readContract({ address: c.tusd8, abi: balanceAbi, functionName: "balanceOf", args: [account] }),
  };
}

export interface ViewResponse {
  status: number;
  body: Record<string, unknown>;
}

const ok = (body: Record<string, unknown>): ViewResponse => ({ status: 200, body: { ok: true, ...body } });
const bad = (message: string): ViewResponse => ({ status: 400, body: { ok: false, error: "bad_request", message } });
const notFound = (message: string): ViewResponse => ({ status: 404, body: { ok: false, error: "not_found", message } });

export function createChainView(o: { config: CagarConfig; addressSet: "aevum" | "local"; reader: ChainReader }) {
  const byId = new Map(o.config.merchants.map((m) => [m.id, m] as const));
  const idByAddress = new Map(o.config.merchants.map((m) => [m[o.addressSet].merchant.toLowerCase(), m.id] as const));

  return {
    /**
     * GET /api/merchants/<id>: the configured listing next to what MerchantRegistry says about its address.
     * verified = registered, active, and the on-chain name is the name the page shows.
     */
    async merchant(id: string): Promise<ViewResponse> {
      const m = byId.get(id);
      if (!m) return notFound("No listing with this id.");
      const address = m[o.addressSet].merchant;
      const onChain = await o.reader.merchantOf(address);
      const registered = !ZERO.test(onChain.payout);
      return ok({
        id: m.id,
        displayName: m.displayName,
        demo: m.demo,
        address,
        registered,
        active: registered && onChain.active,
        nameOnChain: registered ? onChain.displayName : null,
        verified: registered && onChain.active && onChain.displayName === m.displayName,
      });
    },

    /** GET /api/holds/<holdId>/state: the hold as the vault holds it now (amounts in base units). */
    async hold(holdId: string): Promise<ViewResponse> {
      if (!isHex(holdId) || holdId.length !== 66) return bad("Hold id must be 32 bytes of hex.");
      const h = await o.reader.holdOf(holdId.toLowerCase() as Hex);
      if (h.status === HoldStatus.None) return notFound("No hold with this id on chain.");
      const remaining = h.status === HoldStatus.Open ? h.authorized - h.captured - h.released : 0n;
      return ok({
        holdId: holdId.toLowerCase(),
        status: h.status === HoldStatus.Open ? "open" : "closed",
        payer: h.payer,
        merchant: h.merchant,
        merchantId: idByAddress.get(h.merchant.toLowerCase()) ?? null,
        authorized: h.authorized.toString(),
        captured: h.captured.toString(),
        released: h.released.toString(),
        remaining: remaining.toString(),
        expiresAt: Number(h.expiresAt),
        mandateId: ZERO.test(h.mandateId) ? null : h.mandateId,
      });
    },

    /** GET /api/tx/<hash>: pending until mined, then success or reverted. */
    async tx(hash: string): Promise<ViewResponse> {
      if (!isHex(hash) || hash.length !== 66) return bad("Transaction hash must be 32 bytes of hex.");
      const r = await o.reader.receipt(hash as Hash);
      return ok(r ? { hash, status: r.status, blockNumber: Number(r.blockNumber) } : { hash, status: "pending", blockNumber: null });
    },

    /** GET /api/balance/<address>: tUSD8 balance in base units ("Use my wallet" shows a clear message at 0). */
    async balance(account: string): Promise<ViewResponse> {
      if (!isAddress(account, { strict: false })) return bad("Not an address.");
      const a = getAddress(account);
      return ok({ address: a, balance: (await o.reader.balanceOf(a)).toString(), decimals: o.config.token.decimals });
    },
  };
}

export type ChainView = ReturnType<typeof createChainView>;
