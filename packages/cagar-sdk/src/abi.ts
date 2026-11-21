import { parseAbi } from "viem";
import { mandateErrors } from "./mandate-abi";

/** The parts of HoldVault that clients, the relayer and the scripts call, with every named error so viem decodes reverts. */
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
  "function quoteHashOf(HoldQuote q) pure returns (bytes32)",
  "function quoteDigest(bytes32 quoteHash) view returns (bytes32)",
  "function holdRequestDigest(bytes32 mandateId, bytes32 quoteHash, uint256 deadline) view returns (bytes32)",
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

/** Hold.status values. */
export const HoldStatus = { None: 0, Open: 1, Closed: 2 } as const;

/** MerchantRegistry reads: what a wallet or page shows before the payer signs (the payee check). */
export const merchantRegistryAbi = parseAbi([
  "struct Merchant { string displayName; address payout; address captureKey; address quoteSigner; bool active; }",
  "function merchantOf(address merchant) view returns (Merchant)",
  "function isRegistered(address merchant) view returns (bool)",
]);
