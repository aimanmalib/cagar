import { isAbsolute, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { signerFor } from "../../scripts/lib/accounts";
import { clientsFor } from "../../scripts/lib/chain";
import { CONFIG_URL, deploymentFor, loadConfig, networkByName, readDeployment } from "../../scripts/lib/config";
import { createIndexer, viemIndexerChain } from "./indexer/indexer";
import { openStore, type Store } from "./indexer/store";
import { createKeeper } from "./keeper/keeper";
import { commandAlert } from "./keeper/notify";
import { viemChain } from "./relayer/chain";
import { createRelayer, type Relayer } from "./relayer/relayer";
import { createWorker, type Worker } from "./worker";

/**
 * Build the server parts from the environment, once per process (the relayer's nonce queue and limits, and the
 * SQLite handle, must be shared by the API routes and the worker; Next may load this module more than once, so
 * the instances live on globalThis):
 * - CAGAR_NETWORK: a network name in config/cagar.json (aevum, fork, anvil). Required.
 * - CAGAR_RPC / CAGAR_DEPLOYMENT: optional overrides of the configured RPC URL and deployment file.
 * - CAGAR_CONFIG: path to config/cagar.json when the code runs from a bundle (e.g. `next start`), where a
 *   path relative to this source file no longer points at the repository.
 * - CAGAR_DB: SQLite file of the indexer. Default: state/indexer/<chainId>.sqlite beside config/.
 * - CAGAR_NOTIFY_CMD: executable the keeper runs with one alert message (ADR 0009). Unset = log only.
 * - Keys: on non-local networks the relayer and demo guest keys come from the .env names in the config and
 *   must derive to the configured addresses; local networks use anvil's public accounts.
 * CAGAR_DEMO_GUEST=off turns demo guest mode off.
 */
interface Instances {
  relayer?: Relayer;
  store?: Store;
  activityLimit?: number;
  worker?: Worker;
}
const KEY = Symbol.for("cagar.server");
const shared = ((globalThis as Record<symbol, Instances>)[KEY] ??= {});

function context(env: NodeJS.ProcessEnv) {
  const name = env.CAGAR_NETWORK?.trim();
  if (!name) throw new Error("CAGAR_NETWORK is not set");
  const configPath = env.CAGAR_CONFIG?.trim();
  const configUrl = configPath ? pathToFileURL(isAbsolute(configPath) ? configPath : resolve(configPath)) : CONFIG_URL;
  const config = loadConfig(configUrl);
  const configured = networkByName(config, name);
  const net = env.CAGAR_RPC ? { ...configured, rpc: env.CAGAR_RPC } : configured;
  const deployment = env.CAGAR_DEPLOYMENT ? readDeployment(env.CAGAR_DEPLOYMENT) : deploymentFor(net);
  return { config, configUrl, net, deployment, ...clientsFor(net) };
}

export function relayerFromEnv(env: NodeJS.ProcessEnv = process.env): Relayer {
  if (shared.relayer) return shared.relayer;
  const { config, net, deployment, publicClient, wallet } = context(env);
  const set = net.addressSet;
  const { relayer, demoGuest } = config.accounts;
  const account = signerFor(net, relayer[set], relayer.env, env);
  const guest = env.CAGAR_DEMO_GUEST === "off" ? undefined : signerFor(net, demoGuest[set], demoGuest.env, env);
  shared.relayer = createRelayer({
    config,
    addressSet: set,
    deployment,
    chain: viemChain(publicClient, wallet(account), account),
    demoGuest: guest,
  });
  return shared.relayer;
}

/** The indexer's SQLite store (read by the activity route, written by the worker). */
export function storeFromEnv(env: NodeJS.ProcessEnv = process.env): Store {
  if (shared.store) return shared.store;
  const { config, configUrl, deployment } = context(env);
  shared.activityLimit = config.indexer.activityLimit;
  const dbPath = env.CAGAR_DB?.trim();
  const file = dbPath
    ? resolve(dbPath)
    : fileURLToPath(new URL(`../state/indexer/${deployment.chainId}.sqlite`, configUrl));
  shared.store = openStore(file, `${deployment.chainId}:${deployment.holdVault.toLowerCase()}`);
  return shared.store;
}

/** Activity feed for the app: live counts and the newest indexed events (at most indexer.activityLimit). */
export function activityFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const store = storeFromEnv(env);
  return { counts: store.counts(), events: store.recent(shared.activityLimit!) };
}

/** Indexer + keeper loop, sharing the relayer and store above. Call `.start()` once. */
export function workerFromEnv(env: NodeJS.ProcessEnv = process.env): Worker {
  if (shared.worker) return shared.worker;
  const { config, deployment, publicClient } = context(env);
  const store = storeFromEnv(env);
  const relayer = relayerFromEnv(env);
  const indexer = createIndexer({
    store,
    chain: viemIndexerChain(publicClient, [deployment.holdVault, deployment.mandateBook]),
    startBlock: deployment.startBlock,
    config: config.indexer,
  });
  const keeper = createKeeper({
    store,
    release: (holdId) => relayer.releaseExpired(holdId),
    chainTime: async () => Number((await publicClient.getBlock()).timestamp),
    alertAfterFailures: config.keeper.alertAfterFailures,
    alert: commandAlert(env.CAGAR_NOTIFY_CMD),
  });
  shared.worker = createWorker({ indexer, keeper, pollMs: config.indexer.pollSeconds * 1000, keeperMs: config.keeper.intervalSeconds * 1000 });
  return shared.worker;
}
