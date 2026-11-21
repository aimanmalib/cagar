import { parseAbi } from "viem";

/**
 * MandateBook errors. The vault calls into the book, so a failed agent hold can revert with any of these;
 * both ABIs list them so viem decodes the name.
 */
export const mandateErrors = [
  "error MandateRevoked(bytes32 mandateId)",
  "error MandateExpired(bytes32 mandateId)",
  "error AgentMismatch(address signer, address agent)",
  "error MerchantNotAllowed(address merchant)",
  "error OverPerHoldCap(uint256 amount, uint256 cap)",
  "error OverExposureCap(uint256 wouldBe, uint256 cap)",
  "error HoldTooLong(uint256 holdSeconds, uint256 cap)",
  "error BadOwnerSig()",
  "error MandateExists(bytes32 mandateId)",
  "error UnknownMandate(bytes32 mandateId)",
  "error NotMandateOwner(address caller)",
  "error BadMerchantList(uint256 length)",
  "error InsufficientAllowance(uint256 allowance, uint256 needed)",
  "error SignatureExpired()",
  "error NotVault(address caller)",
] as const;

/** The parts of MandateBook the relayer and scripts call. */
export const mandateBookAbi = parseAbi([
  "struct Mandate { address owner; address agent; uint128 maxPerHold; uint128 maxOpenExposure; uint64 maxHoldSeconds; uint64 validUntil; address[] merchants; bytes32 salt; }",
  "struct PermitArgs { uint256 value; uint256 deadline; uint8 v; bytes32 r; bytes32 s; }",
  "function registerMandate(Mandate m, bytes ownerSig) returns (bytes32)",
  "function permitAndRegister(PermitArgs p, Mandate m, bytes ownerSig) returns (bytes32)",
  "function mandateIdOf(Mandate m) view returns (bytes32)",
  "function mandateOf(bytes32 mandateId) view returns (Mandate)",
  "function revoke(bytes32 mandateId)",
  "function revokeWithSig(bytes32 mandateId, uint256 deadline, bytes ownerSig)",
  "function isRevoked(bytes32 mandateId) view returns (bool)",
  "function openExposure(bytes32 mandateId) view returns (uint128)",
  "event MandateRegistered(bytes32 indexed mandateId, address indexed owner, address indexed agent, uint128 maxPerHold, uint128 maxOpenExposure, uint64 maxHoldSeconds, uint64 validUntil, address[] merchants)",
  "error BadAgentSig()",
  "error ZeroAddress()",
  ...mandateErrors,
]);
