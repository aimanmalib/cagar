import { encodeAbiParameters, hashStruct, keccak256, type Address, type Hex } from "viem";

/**
 * Typed data a Cagar client signs. Every helper here mirrors one function of the contracts, and the API cycle
 * (scripts/cycle-api.ts) compares them with the deployed contract on each run.
 */

/** `HoldVault.holdIdOf`: one hold per (merchant, merchantRef). */
export function holdIdOf(merchant: Address, merchantRef: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [merchant, merchantRef]));
}

/** `HoldVault.authorizationNonce`: binds the hold, payer, amount and expiry into the signed EIP-3009 nonce. */
export function authorizationNonce(holdId: Hex, payer: Address, amount: bigint, expiresAt: bigint): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "uint64" }],
      [holdId, payer, amount, expiresAt],
    ),
  );
}

/** EIP-712 domain of tUSD8 (and of MockUSD8, which copies it). */
export function tusd8Domain(chainId: number, token: Address) {
  return { name: "tUSD8", version: "2", chainId, verifyingContract: token } as const;
}

export function holdVaultDomain(chainId: number, holdVault: Address) {
  return { name: "Cagar HoldVault", version: "1", chainId, verifyingContract: holdVault } as const;
}

export function mandateBookDomain(chainId: number, mandateBook: Address) {
  return { name: "Cagar MandateBook", version: "1", chainId, verifyingContract: mandateBook } as const;
}

/** EIP-3009 authorization the payer signs for a guest hold (`to` = HoldVault). */
export const receiveWithAuthorizationTypes = {
  ReceiveWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

/** EIP-2612 permit of tUSD8 (mandate owners approve the vault with it). */
export const permitTypes = {
  Permit: [
    { name: "owner", type: "address" },
    { name: "spender", type: "address" },
    { name: "value", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** A merchant's signed offer of a hold (signed by its `quoteSigner`, HoldVault domain). */
export const holdQuoteTypes = {
  HoldQuote: [
    { name: "merchant", type: "address" },
    { name: "merchantRef", type: "bytes32" },
    { name: "amount", type: "uint128" },
    { name: "holdSeconds", type: "uint64" },
    { name: "quoteDeadline", type: "uint64" },
  ],
} as const;

/** An agent's request to place the hold in `quoteHash` under its mandate (HoldVault domain). */
export const holdRequestTypes = {
  HoldRequest: [
    { name: "mandateId", type: "bytes32" },
    { name: "quoteHash", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** The limits an owner gives an agent (MandateBook domain). */
export const mandateTypes = {
  Mandate: [
    { name: "owner", type: "address" },
    { name: "agent", type: "address" },
    { name: "maxPerHold", type: "uint128" },
    { name: "maxOpenExposure", type: "uint128" },
    { name: "maxHoldSeconds", type: "uint64" },
    { name: "validUntil", type: "uint64" },
    { name: "merchants", type: "address[]" },
    { name: "salt", type: "bytes32" },
  ],
} as const;

/** The owner's signed revoke of a mandate (MandateBook domain); anyone may submit it with `revokeWithSig`. */
export const revokeTypes = {
  Revoke: [
    { name: "mandateId", type: "bytes32" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export interface HoldQuote {
  merchant: Address;
  merchantRef: Hex;
  amount: bigint;
  holdSeconds: bigint;
  quoteDeadline: bigint;
}

export interface Mandate {
  owner: Address;
  agent: Address;
  maxPerHold: bigint;
  maxOpenExposure: bigint;
  maxHoldSeconds: bigint;
  validUntil: bigint;
  merchants: readonly Address[];
  salt: Hex;
}

/** `HoldVault.quoteHashOf`: the EIP-712 struct hash of a quote, which the agent's HoldRequest names. */
export function quoteHashOf(quote: HoldQuote): Hex {
  return hashStruct({ types: holdQuoteTypes, primaryType: "HoldQuote", data: quote });
}
