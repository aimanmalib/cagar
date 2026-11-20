import type { Address, LocalAccount } from "viem";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import type { NetworkConfig } from "./config";

/** anvil's public default mnemonic. Its keys are only ever used on local chains. */
export const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
const ANVIL_ACCOUNTS = 20;

/**
 * The account that signs for `address` on network `n`.
 * - Local chain: the anvil default account with that address (public keys, local only).
 * - Otherwise: the private key in env variable `envName`, which must derive to `address`.
 * Keys are never printed; errors name the variable, not its value.
 */
export function signerFor(
  n: NetworkConfig,
  address: Address,
  envName: string,
  env: NodeJS.ProcessEnv = process.env,
): LocalAccount {
  if (n.local) {
    for (let i = 0; i < ANVIL_ACCOUNTS; i++) {
      const account = mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: i });
      if (account.address === address) return account;
    }
    throw new Error(`${address} is not one of anvil's first ${ANVIL_ACCOUNTS} accounts (config local address set)`);
  }
  const key = env[envName];
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error(`${envName} is missing or not a private key in .env`);
  const account = privateKeyToAccount(key as `0x${string}`);
  if (account.address !== address) throw new Error(`${envName} does not belong to ${address} (config/cagar.json)`);
  return account;
}
