import { erc20Abi, type Abi, type Address, type Hash, type Hex, type LocalAccount, type PublicClient, type WalletClient } from "viem";
import { holdVaultAbi } from "@cagar/sdk";
import { mandateBookAbi } from "@cagar/sdk";
import type { MandateArg } from "./requests";

export interface ContractCall {
  address: Address;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
}

/** Everything the relayer needs from the chain. Tests pass a fake; production wraps viem (below). */
export interface RelayChain {
  readonly chainId: number;
  readonly relayer: Address;
  /** Throws (with the contract error inside) when the call would revert. */
  simulate(call: ContractCall): Promise<void>;
  /** Sign and broadcast a legacy (type 0) transaction with this nonce; returns its hash. */
  send(call: ContractCall, nonce: number): Promise<Hash>;
  pendingNonce(): Promise<number>;
  holdStatus(vault: Address, holdId: Hex): Promise<number>;
  mandateIdOf(book: Address, m: MandateArg): Promise<Hex>;
  /** Token balance in base units (the demo guest is checked before the server signs a hold for it). */
  tokenBalance(token: Address, owner: Address): Promise<bigint>;
}

/**
 * viem implementation. Aevum takes legacy transactions only (no EIP-1559), so the gas price is read from
 * the node and the gas limit estimated before each send.
 */
export function viemChain(publicClient: PublicClient, wallet: WalletClient, account: LocalAccount): RelayChain {
  const chainId = wallet.chain?.id ?? publicClient.chain?.id;
  if (chainId === undefined) throw new Error("viemChain needs clients with a chain");
  return {
    chainId,
    relayer: account.address,
    async simulate(call) {
      await publicClient.simulateContract({ ...call, account } as Parameters<PublicClient["simulateContract"]>[0]);
    },
    async send(call, nonce) {
      const [gas, gasPrice] = await Promise.all([
        publicClient.estimateContractGas({ ...call, account } as Parameters<PublicClient["estimateContractGas"]>[0]),
        publicClient.getGasPrice(),
      ]);
      return wallet.writeContract({
        ...call,
        account,
        chain: wallet.chain,
        type: "legacy",
        nonce,
        gas: (gas * 12n) / 10n,
        gasPrice,
      } as Parameters<WalletClient["writeContract"]>[0]);
    },
    pendingNonce: () => publicClient.getTransactionCount({ address: account.address, blockTag: "pending" }),
    async holdStatus(vault, holdId) {
      const hold = await publicClient.readContract({ address: vault, abi: holdVaultAbi, functionName: "holdOf", args: [holdId] });
      return hold.status;
    },
    mandateIdOf: (book, m) =>
      publicClient.readContract({ address: book, abi: mandateBookAbi, functionName: "mandateIdOf", args: [m] }),
    tokenBalance: (token, owner) => publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] }),
  };
}
