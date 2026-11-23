import { formatUnits, type Address, type Hash, type Hex, type LocalAccount, type PublicClient, type WalletClient } from "viem";
import { holdVaultAbi, HoldStatus } from "@cagar/sdk";
import { signerFor } from "../../../scripts/lib/accounts";
import type { CagarConfig, NetworkConfig } from "../../../scripts/lib/config";

export interface Released {
  holdId: Hex;
  /** The release transaction, or null when the hold was left for the keeper. */
  tx: Hash | null;
  note: string;
}

/**
 * Live chains (ADR 0025): the host releases the holds a drill run or an agent cycle left open, with its capture key,
 * so the demo owner's tUSD8 is free for the next run instead of waiting for expiry. A capture key without gas, or a
 * hold already closed, is left alone; the keeper releases an open hold when it expires.
 */
export async function releaseOpenHolds(o: {
  config: CagarConfig;
  net: NetworkConfig;
  publicClient: PublicClient;
  wallet: (account: LocalAccount) => WalletClient;
  holdVault: Address;
  holdIds: readonly Hex[];
}): Promise<Released[]> {
  const out: Released[] = [];
  const set = o.net.addressSet;
  for (const holdId of o.holdIds) {
    const hold = await o.publicClient.readContract({ address: o.holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] });
    if (hold.status !== HoldStatus.Open) {
      out.push({ holdId, tx: null, note: "already closed" });
      continue;
    }
    const merchant = o.config.merchants.find((m) => m[set].merchant.toLowerCase() === hold.merchant.toLowerCase());
    if (!merchant) {
      out.push({ holdId, tx: null, note: "unknown merchant, left for the keeper" });
      continue;
    }
    const key = signerFor(o.net, merchant[set].captureSigner, `${merchant.env}_CAPTURE_PRIVATE_KEY`);
    const call = { address: o.holdVault, abi: holdVaultAbi, functionName: "release", args: [holdId], account: key } as const;
    const [gas, gasPrice, balance] = await Promise.all([
      o.publicClient.estimateContractGas(call),
      o.publicClient.getGasPrice(),
      o.publicClient.getBalance({ address: key.address }),
    ]);
    const limit = (gas * 12n) / 10n;
    if (balance < limit * gasPrice) {
      out.push({ holdId, tx: null, note: `${merchant.id} capture key has ${formatUnits(balance, 18)} gas, left for the keeper` });
      continue;
    }
    const w = o.wallet(key);
    const tx = await w.writeContract({ ...call, chain: w.chain, type: "legacy", gas: limit, gasPrice });
    const receipt = await o.publicClient.waitForTransactionReceipt({ hash: tx });
    if (receipt.status !== "success") throw new Error(`release of ${holdId} reverted (tx ${tx})`);
    out.push({ holdId, tx, note: `released by ${merchant.id}` });
  }
  return out;
}
