import { holdVaultAbi, mandateBookAbi } from "@cagar/sdk";
import type { Address, PublicClient } from "viem";
import type { AgentChain } from "./tools";

/** Chain reads for the agent: the mandate and its exposure from MandateBook, holds from the vault. */
export function viemAgentChain(client: PublicClient, c: { holdVault: Address; mandateBook: Address }): AgentChain {
  const book = { address: c.mandateBook, abi: mandateBookAbi } as const;
  return {
    mandateOf: (mandateId) => client.readContract({ ...book, functionName: "mandateOf", args: [mandateId] }),
    isRevoked: (mandateId) => client.readContract({ ...book, functionName: "isRevoked", args: [mandateId] }),
    openExposure: (mandateId) => client.readContract({ ...book, functionName: "openExposure", args: [mandateId] }),
    holdOf: (holdId) => client.readContract({ address: c.holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] }),
    async waitForReceipt(hash) {
      return (await client.waitForTransactionReceipt({ hash, timeout: 120_000 })).status;
    },
  };
}
