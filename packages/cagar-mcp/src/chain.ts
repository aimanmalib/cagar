import { holdVaultAbi, mandateBookAbi } from "@cagar/sdk";
import type { Address, PublicClient } from "viem";
import type { McpChain } from "./tools";

/** The tools' chain reads over viem: MandateBook for the mandate, HoldVault for holds, the latest block for time. */
export function viemMcpChain(
  client: PublicClient,
  c: { chainId: number; holdVault: Address; mandateBook: Address; receiptTimeoutMs: number },
): McpChain {
  const book = { address: c.mandateBook, abi: mandateBookAbi } as const;
  return {
    chainId: c.chainId,
    holdVault: c.holdVault,
    mandateOf: (mandateId) => client.readContract({ ...book, functionName: "mandateOf", args: [mandateId] }),
    isRevoked: (mandateId) => client.readContract({ ...book, functionName: "isRevoked", args: [mandateId] }),
    openExposure: (mandateId) => client.readContract({ ...book, functionName: "openExposure", args: [mandateId] }),
    holdOf: (holdId) => client.readContract({ address: c.holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] }),
    chainTime: async () => Number((await client.getBlock()).timestamp),
    async waitForReceipt(hash) {
      return (await client.waitForTransactionReceipt({ hash, timeout: c.receiptTimeoutMs })).status;
    },
  };
}
