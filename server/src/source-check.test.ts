import { afterEach, describe, expect, it } from "vitest";
import { cachedSources, isVerified, readSources, resetSourcesCache, type FetchLike } from "./source-check";

const EXPLORER = "https://explorer.example/";
const A = "0x00000000000000000000000000000000000000a1" as const;
const B = "0x00000000000000000000000000000000000000b2" as const;
const C = "0x00000000000000000000000000000000000000c3" as const;
const contracts = { holdVault: A, mandateBook: B, merchantRegistry: C };

/** A fake explorer: answers by address, records the URLs asked. */
function explorer(byAddress: Record<string, unknown | Error>, urls: string[] = []): FetchLike {
  return async (url) => {
    urls.push(url);
    const v = byAddress[url.split("/").pop()!];
    if (v instanceof Error) throw v;
    if (v === 404) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => v };
  };
}

afterEach(() => resetSourcesCache());

describe("isVerified", () => {
  it("is true only when the explorer answers is_verified: true", async () => {
    const urls: string[] = [];
    const f = explorer({ [A]: { is_verified: true }, [B]: { is_verified: false }, [C]: { deployed_bytecode: "0x60" } }, urls);
    expect(await isVerified(EXPLORER, A, f, 50)).toBe(true);
    expect(await isVerified(EXPLORER, B, f, 50)).toBe(false);
    expect(await isVerified(EXPLORER, C, f, 50)).toBe(false);
    expect(urls[0]).toBe(`https://explorer.example/api/v2/smart-contracts/${A}`);
  });

  it("is false when the explorer fails, answers an error status, or does not answer in time", async () => {
    expect(await isVerified(EXPLORER, A, explorer({ [A]: new Error("ECONNREFUSED") }), 50)).toBe(false);
    expect(await isVerified(EXPLORER, A, explorer({ [A]: 404 }), 50)).toBe(false);
    const hanging: FetchLike = (_url, init) => new Promise((_ok, fail) => init.signal.addEventListener("abort", () => fail(new Error("aborted"))));
    expect(await isVerified(EXPLORER, A, hanging, 20)).toBe(false);
  });
});

describe("readSources", () => {
  it("reads each contract on its own, so one failure does not hide the others", async () => {
    const f = explorer({ [A]: { is_verified: true }, [B]: new Error("reset"), [C]: { is_verified: true } });
    expect(await readSources(EXPLORER, contracts, f, 50)).toEqual({ holdVault: true, mandateBook: false, merchantRegistry: true });
  });
});

describe("cachedSources", () => {
  it("reuses one answer for ttlSeconds, then asks the explorer again", async () => {
    const urls: string[] = [];
    let verified = false;
    const f: FetchLike = async (url) => (urls.push(url), { ok: true, json: async () => ({ is_verified: verified }) });
    const opts = { ttlSeconds: 600, timeoutMs: 50, fetcher: f };
    expect((await cachedSources(EXPLORER, contracts, { ...opts, now: 0 })).holdVault).toBe(false);
    verified = true;
    expect((await cachedSources(EXPLORER, contracts, { ...opts, now: 599_000 })).holdVault).toBe(false);
    expect(urls).toHaveLength(3);
    expect(await cachedSources(EXPLORER, contracts, { ...opts, now: 600_000 })).toEqual({ holdVault: true, mandateBook: true, merchantRegistry: true });
    expect(urls).toHaveLength(6);
  });
});
