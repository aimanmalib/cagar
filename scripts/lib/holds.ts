import { encodeAbiParameters, keccak256, parseAbi, type Address, type Hex } from "viem";
import { mandateErrors } from "./mandates";

/** The parts of the Cagar contracts the scripts call (full ABIs come with the SDK). */
export const holdVaultAbi = parseAbi([
  "struct Terms { address merchant; bytes32 merchantRef; address payer; uint128 amount; uint64 expiresAt; }",
  "struct Hold { address payer; uint64 expiresAt; address merchant; uint8 status; uint128 authorized; uint128 captured; uint128 released; bytes32 mandateId; }",
  "struct HoldQuote { address merchant; bytes32 merchantRef; uint128 amount; uint64 holdSeconds; uint64 quoteDeadline; }",
  "function authorizeWithReceive(Terms terms, uint256 validAfter, uint256 validBefore, uint8 v, bytes32 r, bytes32 s) returns (bytes32)",
  "function authorizeByAgent(bytes32 mandateId, HoldQuote quote, bytes quoteSig, uint256 requestDeadline, bytes agentSig) returns (bytes32)",
  "function releaseExpired(bytes32 holdId)",
  "function capture(bytes32 holdId, uint128 amount, bytes32 itemsHash)",
  "function release(bytes32 holdId)",
  "function holdIdOf(address merchant, bytes32 merchantRef) pure returns (bytes32)",
  "function authorizationNonce(bytes32 holdId, address payer, uint256 amount, uint64 expiresAt) pure returns (bytes32)",
  "function holdOf(bytes32 holdId) view returns (Hold)",
  "function remaining(bytes32 holdId) view returns (uint256)",
  "event HoldAuthorized(bytes32 indexed holdId, address indexed payer, address indexed merchant, bytes32 merchantRef, uint256 amount, uint64 expiresAt, bytes32 mandateId)",
  "event Captured(bytes32 indexed holdId, uint256 amount, bytes32 itemsHash, uint256 totalCaptured)",
  "event Released(bytes32 indexed holdId, address indexed payer, uint256 amount, bool expired)",
  // Named errors, so a failed simulation reads as e.g. `HoldExists` instead of raw revert data.
  "error HoldExists(bytes32 holdId)",
  "error UnknownMerchant(address merchant)",
  "error MerchantInactive(address merchant)",
  "error NotCaptureKey(address caller)",
  "error HoldExpired(bytes32 holdId)",
  "error HoldNotExpired(bytes32 holdId)",
  "error ExceedsRemaining(uint256 amount, uint256 remaining)",
  "error HoldClosed(bytes32 holdId)",
  "error BadQuoteSig()",
  "error BadAgentSig()",
  "error QuoteExpired()",
  "error UnknownHold(bytes32 holdId)",
  "error ZeroAmount()",
  "error ZeroAddress()",
  ...mandateErrors,
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function mint(address to, uint256 amount)",
  "function configureMinter(address minter, uint256 allowance) returns (bool)",
]);

/** Hold.status values. */
export const HoldStatus = { None: 0, Open: 1, Closed: 2 } as const;

export function holdIdOf(merchant: Address, merchantRef: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [merchant, merchantRef]));
}

/** Same as `HoldVault.authorizationNonce`: binds the hold, payer, amount and expiry into the signed EIP-3009 nonce. */
export function authorizationNonce(holdId: Hex, payer: Address, amount: bigint, expiresAt: bigint): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "uint64" }],
      [holdId, payer, amount, expiresAt],
    ),
  );
}

export interface ReceiptItem {
  /** English label, the canonical text of the receipt line. */
  label: string;
  /** Base units (6 decimals). */
  amount: bigint;
}

/**
 * `itemsHash` passed to `capture` (ADR 0006): keccak256 of the ABI-encoded `(string label, uint256 amount)[]`.
 * Anyone holding the receipt lines can recompute it and compare with the `Captured` event.
 */
export function itemsHash(items: readonly ReceiptItem[]): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "tuple[]", components: [{ name: "label", type: "string" }, { name: "amount", type: "uint256" }] }],
      [items.map((i) => ({ label: i.label, amount: i.amount }))],
    ),
  );
}

/** EIP-712 domain of tUSD8 (and of MockUSD8, which copies it). */
export function tusd8Domain(chainId: number, token: Address) {
  return { name: "tUSD8", version: "2", chainId, verifyingContract: token } as const;
}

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
