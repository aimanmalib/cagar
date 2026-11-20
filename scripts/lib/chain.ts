import {
  createPublicClient,
  createTestClient,
  createWalletClient,
  defineChain,
  http,
  parseAbi,
  type Address,
  type Hash,
  type LocalAccount,
  type PublicClient,
} from "viem";
import type { NetworkConfig } from "./config";
import { erc20Abi } from "./holds";

export function chainOf(n: NetworkConfig) {
  return defineChain({
    id: n.chainId,
    name: `cagar-${n.chainId}`,
    nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
    rpcUrls: { default: { http: [n.rpc] } },
  });
}

export function clientsFor(n: NetworkConfig) {
  const chain = chainOf(n);
  const publicClient = createPublicClient({ chain, transport: http(n.rpc) }) as PublicClient;
  const wallet = (account: LocalAccount) => createWalletClient({ account, chain, transport: http(n.rpc) });
  return { chain, publicClient, wallet };
}

/** Refuse to run against an RPC whose chain id differs from the config (wrong port, wrong network). */
export async function requireChain(publicClient: PublicClient, n: NetworkConfig): Promise<void> {
  const id = await publicClient.getChainId();
  if (id !== n.chainId) throw new Error(`RPC ${n.rpc} is chain ${id}, config expects ${n.chainId}`);
}

/** Wait for a transaction and fail loudly unless it succeeded. */
export async function confirmed(publicClient: PublicClient, hash: Hash, what: string): Promise<Hash> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${what} reverted (tx ${hash})`);
  return hash;
}

const fiatTokenAbi = parseAbi(["function masterMinter() view returns (address)"]);

/**
 * Local chains only: make sure `to` holds at least `atLeast` of the token.
 * - anvil (MockUSD8): anyone may mint, so `funder` mints.
 * - fork (real tUSD8): impersonate tUSD8's master minter, as `make deal` does.
 */
export async function topUpLocal(
  n: NetworkConfig,
  token: Address,
  to: Address,
  atLeast: bigint,
  funder: LocalAccount,
): Promise<boolean> {
  if (!n.local) throw new Error("topUpLocal runs on local chains only");
  const { chain, publicClient, wallet } = clientsFor(n);
  const balance = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [to] });
  if (balance >= atLeast) return false;
  const missing = atLeast - balance;
  if (n.token === null) {
    const hash = await wallet(funder).writeContract({ address: token, abi: erc20Abi, functionName: "mint", args: [to, missing] });
    await confirmed(publicClient, hash, "mint");
    return true;
  }
  const minter = await publicClient.readContract({ address: token, abi: fiatTokenAbi, functionName: "masterMinter" });
  const test = createTestClient({ chain, mode: "anvil", transport: http(n.rpc) });
  await test.setBalance({ address: minter, value: 10n ** 18n });
  await test.impersonateAccount({ address: minter });
  const asMinter = createWalletClient({ account: minter, chain, transport: http(n.rpc) });
  await confirmed(
    publicClient,
    await asMinter.writeContract({ address: token, abi: erc20Abi, functionName: "configureMinter", args: [minter, missing] }),
    "configureMinter",
  );
  await confirmed(
    publicClient,
    await asMinter.writeContract({ address: token, abi: erc20Abi, functionName: "mint", args: [to, missing] }),
    "mint",
  );
  await test.stopImpersonatingAccount({ address: minter });
  return true;
}
