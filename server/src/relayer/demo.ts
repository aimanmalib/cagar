import { randomBytes } from "node:crypto";
import { toHex, type Address, type Hex, type LocalAccount } from "viem";
import {
  authorizationNonce,
  holdIdOf,
  receiveWithAuthorizationTypes,
  tusd8Domain,
} from "../../../scripts/lib/holds";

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

export async function signDemoAuthorize(guest: LocalAccount, d: DemoHold, merchantRef: Hex = toHex(randomBytes(32))) {
  const expiresAt = BigInt(d.now + d.holdSeconds);
  const validBefore = BigInt(d.now + d.signatureSeconds);
  const holdId = holdIdOf(d.merchant, merchantRef);
  const signature = await guest.signTypedData({
    domain: tusd8Domain(d.chainId, d.token),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization",
    message: {
      from: guest.address,
      to: d.holdVault,
      value: d.amount,
      validAfter: 0n,
      validBefore,
      nonce: authorizationNonce(holdId, guest.address, d.amount, expiresAt),
    },
  });
  return {
    holdId,
    body: {
      terms: {
        merchant: d.merchant,
        merchantRef,
        payer: guest.address,
        amount: d.amount.toString(),
        expiresAt: expiresAt.toString(),
      },
      validAfter: "0",
      validBefore: validBefore.toString(),
      signature,
    },
  };
}
