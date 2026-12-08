import type { LocalAccount, PublicClient, WalletClient } from "viem";
import { signerFor } from "../../scripts/lib/accounts";
import type { CagarConfig, Deployment, NetworkConfig } from "../../scripts/lib/config";
import { serveApi } from "./http/serve";
import { createIndexer, viemIndexerChain } from "./indexer/indexer";
import { openStore } from "./indexer/store";
import { createKeeper } from "./keeper/keeper";
import { createMerchantApi } from "./merchant/book";
import { viemHoldReader } from "./merchant/chain";
import { viemChain } from "./relayer/chain";
import { createRelayer } from "./relayer/relayer";
import { createWorker } from "./worker";

/**
 * The whole server side in one process, on 127.0.0.1, without the web app: relayer, merchant 402 API, indexer
 * (in-memory SQLite) and keeper, behind the same routes as Next (http/routes.ts). Used by scripts/cycle-api.ts.
 * The relayer and merchant clocks follow the chain (offset re-read by `syncClock`), so a local chain whose time
 * earlier runs moved forward still works. Keys: anvil accounts on local chains, the .env names otherwise.
 */
export async function startLocalApi(o: {
  config: CagarConfig;
  net: NetworkConfig;
  deployment: Deployment;
  publicClient: PublicClient;
  wallet: (account: LocalAccount) => WalletClient;
  log?: (line: string) => void;
}) {
  const { config, net, deployment: dep, publicClient } = o;
  const set = net.addressSet;
  let offsetMs = 0;
  const now = () => Date.now() + offsetMs;
  const syncClock = async () => {
    offsetMs = Number((await publicClient.getBlock()).timestamp) * 1000 - Date.now();
  };
  await syncClock();

  const account = signerFor(net, config.accounts.relayer[set], config.accounts.relayer.env);
  const guest = signerFor(net, config.accounts.demoGuest[set], config.accounts.demoGuest.env);
  const store = openStore(":memory:", `${dep.chainId}:${dep.holdVault.toLowerCase()}`);
  const relayer = createRelayer({
    config, addressSet: set, deployment: dep, chain: viemChain(publicClient, o.wallet(account), account), demoGuest: guest, now, log: o.log,
    openHolds: () => store.openHolds(),
  });
  const quoteSigners = new Map(
    config.merchants.map((m) => [m.id, signerFor(net, m[set].quoteSigner, `${m.env}_QUOTE_SIGNER_PRIVATE_KEY`)] as const),
  );
  const merchantApi = createMerchantApi({
    config, addressSet: set, deployment: dep, chainId: net.chainId, quoteSigners, readHold: viemHoldReader(publicClient, dep.holdVault), now,
  });
  const indexer = createIndexer({
    store, chain: viemIndexerChain(publicClient, [dep.holdVault, dep.mandateBook]), startBlock: dep.startBlock, config: config.indexer,
  });
  const keeper = createKeeper({
    store,
    release: (holdId) => relayer.releaseExpired(holdId),
    chainTime: async () => Number((await publicClient.getBlock()).timestamp),
    alertAfterFailures: config.keeper.alertAfterFailures,
    alert: async (m) => o.log?.(`keeper alert: ${m}`),
  });
  const worker = createWorker({
    indexer, keeper, pollMs: config.indexer.pollSeconds * 1000, keeperMs: config.keeper.intervalSeconds * 1000, log: o.log,
  });
  const server = await serveApi({
    relayer: () => relayer, merchantApi: () => merchantApi, store: () => store, activityLimit: config.indexer.activityLimit,
  });
  worker.start();
  return {
    url: server.url,
    relayerAddress: account.address,
    syncClock,
    async close(): Promise<void> {
      worker.stop();
      await server.close();
      store.close();
    },
  };
}
