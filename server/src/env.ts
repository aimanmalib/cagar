import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { signerFor } from "../../scripts/lib/accounts";
import { clientsFor } from "../../scripts/lib/chain";
import { deploymentFor, loadConfig, networkByName, readDeployment } from "../../scripts/lib/config";
import { viemChain } from "./relayer/chain";
import { createRelayer, type Relayer } from "./relayer/relayer";

/**
 * Build the relayer from the environment (one per process, so the nonce queue and limits are shared):
 * - CAGAR_NETWORK: a network name in config/cagar.json (aevum, fork, anvil). Required.
 * - CAGAR_RPC / CAGAR_DEPLOYMENT: optional overrides of the configured RPC URL and deployment file.
 * - CAGAR_CONFIG: path to config/cagar.json when the code runs from a bundle (e.g. `next start`), where a
 *   path relative to this source file no longer points at the repository.
 * - Keys: on non-local networks the relayer and demo guest keys come from the .env names in the config and
 *   must derive to the configured addresses; local networks use anvil's public accounts.
 * CAGAR_DEMO_GUEST=off turns demo guest mode off.
 */
let cached: Relayer | undefined;

export function relayerFromEnv(env: NodeJS.ProcessEnv = process.env): Relayer {
  if (cached) return cached;
  const name = env.CAGAR_NETWORK?.trim();
  if (!name) throw new Error("CAGAR_NETWORK is not set");
  const configPath = env.CAGAR_CONFIG?.trim();
  const config = loadConfig(configPath ? pathToFileURL(isAbsolute(configPath) ? configPath : resolve(configPath)) : undefined);
  const configured = networkByName(config, name);
  const net = env.CAGAR_RPC ? { ...configured, rpc: env.CAGAR_RPC } : configured;
  const deployment = env.CAGAR_DEPLOYMENT ? readDeployment(env.CAGAR_DEPLOYMENT) : deploymentFor(net);
  const set = net.addressSet;
  const { relayer, demoGuest } = config.accounts;
  const account = signerFor(net, relayer[set], relayer.env, env);
  const guest = env.CAGAR_DEMO_GUEST === "off" ? undefined : signerFor(net, demoGuest[set], demoGuest.env, env);
  const { publicClient, wallet } = clientsFor(net);
  cached = createRelayer({
    config,
    addressSet: set,
    deployment,
    chain: viemChain(publicClient, wallet(account), account),
    demoGuest: guest,
  });
  return cached;
}
