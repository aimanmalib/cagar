import { randomBytes } from "node:crypto";
import { toHex, type Address, type Hex, type LocalAccount } from "viem";
import { signGuestHold } from "@cagar/sdk";

/**
 * "Use demo guest" (PRD D7): visitors hold no tUSD8, so the server signs the guest's EIP-3009 authorization
 * with the demo guest's testnet key. The resulting body is exactly what a wallet would send to `authorize`,
 * so it goes through the same checks, limits and simulation as any other hold.
 */
export interface DemoHold {
  chainId: number;
  token: Address;
  holdVault: Address;
  merchant: Address;
  amount: bigint;
  holdSeconds: number;
  signatureSeconds: number;
  now: number;
}

export function signDemoAuthorize(guest: LocalAccount, d: DemoHold, merchantRef: Hex = toHex(randomBytes(32))) {
  return signGuestHold(guest, {
    chainId: d.chainId,
    token: d.token,
    holdVault: d.holdVault,
    merchant: d.merchant,
    merchantRef,
    amount: d.amount,
    expiresAt: BigInt(d.now + d.holdSeconds),
    validBefore: BigInt(d.now + d.signatureSeconds),
  });
}
