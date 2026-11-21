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
    expect(text).not.toMatch(/PRIVATE_KEY|"env"|0x[0-9a-fA-F]{40}/);
    expect(pub.merchants.some((m) => m.id === pub.web.judgeListing)).toBe(true);
  });

  it("names the network and says when contracts are not deployed there", () => {
    const pub = publicConfigFromEnv({ CAGAR_NETWORK: "aevum" });
    expect(pub.network).toMatchObject({ name: "aevum", chainId: expect.any(Number) });
    expect(pub.network!.contracts === null || typeof pub.network!.contracts.holdVault === "string").toBe(true);
  });
});
