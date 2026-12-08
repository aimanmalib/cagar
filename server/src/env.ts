import { isAbsolute, resolve } from "node:path";
import type { LocalAccount } from "viem";
import { fileURLToPath, pathToFileURL } from "node:url";
import { signerFor } from "../../scripts/lib/accounts";
import { clientsFor } from "../../scripts/lib/chain";
import { CONFIG_URL, deploymentFor, loadConfig, networkByName, readDeployment } from "../../scripts/lib/config";
import { createIndexer, viemIndexerChain } from "./indexer/indexer";
import { openStore, type Store } from "./indexer/store";
import { createKeeper } from "./keeper/keeper";
import { commandAlert } from "./keeper/notify";
import { createMerchantApi, type MerchantApi } from "./merchant/book";
import { viemHoldReader } from "./merchant/chain";
import { viemChain } from "./relayer/chain";
import { createRelayer, type Relayer } from "./relayer/relayer";
import { createChainView, viemChainReader, type ChainView } from "./view/chain-view";
import { createHostDesk, type HostDesk } from "./host/desk";
import type { RelayChain } from "./relayer/chain";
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
 * - Merchant quote keys: `<merchant env>_QUOTE_SIGNER_PRIVATE_KEY` on non-local networks; a merchant whose key is
 *   missing answers 503 on its booking route while the others keep working.
 * - Merchant capture keys (host board, ADR 0013): `<merchant env>_CAPTURE_PRIVATE_KEY` on non-local networks; a
 *   merchant whose key is missing answers 503 on its host routes.
 * CAGAR_DEMO_GUEST=off turns demo guest mode off.
 */
interface Instances {
  relayer?: Relayer;
  store?: Store;
  activityLimit?: number;
  worker?: Worker;
  merchantApi?: MerchantApi;
  chainView?: ChainView;
  hostDesk?: HostDesk;
  merchantIds?: Map<string, string>;
}
const KEY = Symbol.for("cagar.server");
const shared = ((globalThis as Record<symbol, Instances>)[KEY] ??= {});

/** Config, network, deployment and clients from the environment (shared by every *FromEnv). */
export function context(env: NodeJS.ProcessEnv) {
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
    openHolds: () => storeFromEnv(env).openHolds(),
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

/**
 * Activity feed for the app: live counts and the newest indexed events (at most indexer.activityLimit). Events that
 * name a merchant address also carry its listing id, so the page can show the name without knowing addresses.
 */
export function activityFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const store = storeFromEnv(env);
  if (!shared.merchantIds) {
    const { config, net } = context(env);
    shared.merchantIds = new Map(config.merchants.map((m) => [m[net.addressSet].merchant.toLowerCase(), m.id] as const));
  }
  const ids = shared.merchantIds;
  const events = store.recent(shared.activityLimit!).map((e) => ({ ...e, merchantId: e.merchant ? (ids.get(e.merchant.toLowerCase()) ?? null) : null }));
  return { counts: store.counts(), events };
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

/** Merchant 402 booking API (ADR 0010), one quote signer per listed merchant. */
export function merchantApiFromEnv(env: NodeJS.ProcessEnv = process.env): MerchantApi {
  if (shared.merchantApi) return shared.merchantApi;
  const { config, net, deployment, publicClient } = context(env);
  const set = net.addressSet;
  const quoteSigners = new Map<string, LocalAccount>();
  for (const m of config.merchants) {
    try {
      quoteSigners.set(m.id, signerFor(net, m[set].quoteSigner, `${m.env}_QUOTE_SIGNER_PRIVATE_KEY`, env));
    } catch (e) {
      console.error(`[merchant] ${m.id} cannot quote:`, e instanceof Error ? e.message : e);
    }
  }
  shared.merchantApi = createMerchantApi({
    config,
    addressSet: set,
    deployment,
    chainId: net.chainId,
    quoteSigners,
    readHold: viemHoldReader(publicClient, deployment.holdVault),
  });
  return shared.merchantApi;
}

/** Read-only chain views for the checkout and receipt pages (ADR 0012). No key involved. */
export function chainViewFromEnv(env: NodeJS.ProcessEnv = process.env): ChainView {
  if (shared.chainView) return shared.chainView;
  const { config, net, deployment, publicClient } = context(env);
  shared.chainView = createChainView({ config, addressSet: net.addressSet, reader: viemChainReader(publicClient, deployment) });
  return shared.chainView;
}

/** Host board (ADR 0013): capture and release with each demo merchant's capture key; open holds from the indexer. */
export function hostDeskFromEnv(env: NodeJS.ProcessEnv = process.env): HostDesk {
  if (shared.hostDesk) return shared.hostDesk;
  const { config, net, deployment, publicClient, wallet } = context(env);
  const store = storeFromEnv(env);
  const chains = new Map<string, RelayChain>();
  for (const m of config.merchants.filter((x) => x.demo)) {
    try {
      const account = signerFor(net, m[net.addressSet].captureSigner, `${m.env}_CAPTURE_PRIVATE_KEY`, env);
      chains.set(m.id, viemChain(publicClient, wallet(account), account));
    } catch (e) {
      console.error(`[host] ${m.id} cannot capture:`, e instanceof Error ? e.message : e);
    }
  }
  shared.hostDesk = createHostDesk({ config, addressSet: net.addressSet, deployment, chains, openHolds: () => store.openHolds() });
  return shared.hostDesk;
}
