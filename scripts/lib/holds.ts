import { parseAbi } from "viem";

/** Contract ABIs and typed-data helpers live in the SDK (packages/cagar-sdk); scripts re-use them from here. */
export {
  HoldStatus,
  authorizationNonce,
  holdIdOf,
  holdVaultAbi,
  itemsHash,
  receiveWithAuthorizationTypes,
  tusd8Domain,
  type ReceiptItem,
} from "@cagar/sdk";

/** tUSD8 / MockUSD8 calls the scripts make (mint and configureMinter exist on local chains only; recycling uses EIP-3009 transfers). */
export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function mint(address to, uint256 amount)",
  "function configureMinter(address minter, uint256 allowance) returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
]);
