import { holdVaultAbi } from "@cagar/sdk";
import type { Address, Hex, PublicClient } from "viem";
import type { HoldView } from "./book";

/** Reads a hold from the vault for the booking check (a missing hold reads as status None). */
export function viemHoldReader(client: PublicClient, holdVault: Address) {
  return async (holdId: Hex): Promise<HoldView> => {
    const h = await client.readContract({ address: holdVault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] });
    return { payer: h.payer, merchant: h.merchant, status: h.status, authorized: h.authorized, expiresAt: h.expiresAt };
  };
}
