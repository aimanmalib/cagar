import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { statusGet } from "./http/routes";
import { publicConfigFromEnv, readStatus } from "./web";

const base = { timeoutMs: 50, lagBlocks: 10 };

describe("readStatus", () => {
  it("reports up and ok when the indexer is within the lag window", async () => {
    const s = await readStatus({ ...base, blockNumber: async () => 105n, indexedBlock: () => 100 });
    expect(s).toEqual({ rpc: "up", head: 105, indexedBlock: 100, indexer: "ok" });
  });

  it("reports behind past the lag window, and off without indexer data", async () => {
    expect((await readStatus({ ...base, blockNumber: async () => 200n, indexedBlock: () => 100 })).indexer).toBe("behind");
    expect((await readStatus({ ...base, blockNumber: async () => 200n, indexedBlock: () => null })).indexer).toBe("off");
    const noStore = () => {
      throw new Error("CAGAR_NETWORK is not set");
    };
    expect((await readStatus({ ...base, blockNumber: async () => 200n, indexedBlock: noStore })).indexer).toBe("off");
  });

  it("reports the RPC down when it fails or does not answer in time", async () => {
    const failing = await readStatus({ ...base, blockNumber: () => Promise.reject(new Error("ECONNREFUSED")), indexedBlock: () => 1 });
    expect(failing).toMatchObject({ rpc: "down", head: null, indexer: "ok" });
    const hanging = await readStatus({ ...base, blockNumber: () => new Promise<bigint>(() => {}), indexedBlock: () => null });
    expect(hanging).toMatchObject({ rpc: "down", indexer: "off" });
  });
});

describe("statusGet", () => {
  it("answers 200 with the status, 503 when the status cannot be built", async () => {
    const ok = await statusGet(async () => ({ rpc: "up" }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect((await statusGet(() => Promise.reject(new Error("bad config")))).status).toBe(503);
  });
});

describe("publicConfigFromEnv", () => {
  it("exposes merchants without addresses or key names, and no network without CAGAR_NETWORK", () => {
    const pub = publicConfigFromEnv({});
    expect(pub.network).toBeNull();
    expect(pub.merchants.length).toBeGreaterThan(0);
    const text = JSON.stringify(pub);
    // An address is 40 hex digits; the 64-digit hash of the mined refusal (web.agentRefusalTx) is a transaction, not an account.
    expect(text).not.toMatch(/PRIVATE_KEY|"env"|0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/);
    expect(pub.merchants.some((m) => m.id === pub.web.judgeListing)).toBe(true);
  });

  it("names the network and says when contracts are not deployed there", () => {
    const pub = publicConfigFromEnv({ CAGAR_NETWORK: "aevum" });
    expect(pub.network).toMatchObject({ name: "aevum", chainId: expect.any(Number) });
    expect(pub.network!.contracts === null || typeof pub.network!.contracts.holdVault === "string").toBe(true);
  });

  it("takes the contracts from CAGAR_DEPLOYMENT like the API does", () => {
    const dir = mkdtempSync(join(tmpdir(), "cagar-web-"));
    try {
      const a = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;
      const file = join(dir, "deployment.json");
      const d = { chainId: 31337, startBlock: 1, tusd8: a(1), merchantRegistry: a(2), holdVault: a(3), mandateBook: a(4) };
      writeFileSync(file, JSON.stringify(d));
      const pub = publicConfigFromEnv({ CAGAR_NETWORK: "anvil", CAGAR_DEPLOYMENT: file });
      expect(pub.network!.contracts).toEqual({ holdVault: a(3), mandateBook: a(4), merchantRegistry: a(2) });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
