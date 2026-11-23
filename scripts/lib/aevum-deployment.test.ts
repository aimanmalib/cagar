import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The Aevum testnet addresses pinned in config/cagar.json must be the contracts Foundry recorded when it deployed them
 * (contracts/broadcast/Deploy.s.sol/44005/run-latest.json), and docs/TEST-RESULTS.md must cite those deploy
 * transactions. No network: these checks read the committed files only, so they also hold in a fresh clone.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

interface BroadcastTx {
  hash: string;
  transactionType: string;
  contractName: string | null;
  contractAddress: string | null;
  transaction: { from: string; chainId: string };
  additionalContracts?: { contractName: string; address: string }[];
}
interface Broadcast {
  chain: number;
  transactions: BroadcastTx[];
  receipts: { transactionHash: string; status: string; type: string; blockNumber: string }[];
}

const broadcast = JSON.parse(read("contracts/broadcast/Deploy.s.sol/44005/run-latest.json")) as Broadcast;
const config = JSON.parse(read("config/cagar.json")) as {
  networks: { aevum: { chainId: number; tusd8: string; contracts: Record<string, string | number> | null } };
};
const pinned = config.networks.aevum.contracts;
const results = read("docs/TEST-RESULTS.md");

const created = new Map<string, string>();
for (const tx of broadcast.transactions) {
  if (tx.transactionType === "CREATE" && tx.contractName && tx.contractAddress) created.set(tx.contractName, tx.contractAddress);
  for (const extra of tx.additionalContracts ?? []) created.set(extra.contractName, extra.address);
}
const lower = (v: unknown) => String(v).toLowerCase();

describe("Aevum testnet deployment record", () => {
  it("was broadcast to chain 44005 and every transaction succeeded as a legacy transaction", () => {
    expect(broadcast.chain).toBe(44005);
    expect(broadcast.receipts.length).toBe(broadcast.transactions.length);
    for (const r of broadcast.receipts) {
      expect(r.status).toBe("0x1");
      expect(r.type).toBe("0x0");
    }
  });

  it("matches the addresses pinned in config/cagar.json", () => {
    expect(pinned).not.toBeNull();
    expect(pinned!.chainId).toBe(config.networks.aevum.chainId);
    expect(lower(pinned!.tusd8)).toBe(lower(config.networks.aevum.tusd8));
    expect(lower(pinned!.merchantRegistry)).toBe(lower(created.get("MerchantRegistry")));
    expect(lower(pinned!.holdVault)).toBe(lower(created.get("HoldVault")));
    expect(lower(pinned!.mandateBook)).toBe(lower(created.get("MandateBook")));
  });

  it("starts indexing at or before the first deploy block", () => {
    const first = Math.min(...broadcast.receipts.map((r) => Number(BigInt(r.blockNumber))));
    expect(Number(pinned!.startBlock)).toBeLessThanOrEqual(first);
  });

  it("is cited in docs/TEST-RESULTS.md: every deploy transaction and contract address", () => {
    for (const tx of broadcast.transactions) expect(results).toContain(tx.hash);
    for (const key of ["merchantRegistry", "holdVault", "mandateBook"]) expect(lower(results)).toContain(lower(pinned![key]));
  });
});
