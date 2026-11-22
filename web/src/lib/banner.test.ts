import { describe, expect, it } from "vitest";
import { bannerFor, type BannerStatus } from "./banner";
import { translate } from "./i18n";

const ok: BannerStatus = { rpc: "up", head: 120, indexedBlock: 119, indexer: "ok" };

describe("bannerFor", () => {
  it("says nothing while the RPC answers and the indexer keeps up, or before the first answer", () => {
    expect(bannerFor(ok, false, 15)).toBeNull();
    expect(bannerFor({ ...ok, indexer: "off", indexedBlock: null }, false, 15)).toBeNull();
    expect(bannerFor(null, false, 15)).toBeNull();
  });

  it("warns when the RPC is down, with the poll interval, in both languages", () => {
    const b = bannerFor({ rpc: "down", head: null, indexedBlock: 100, indexer: "ok" }, false, 15);
    expect(b).toEqual({ key: "banner.rpcDown", vars: { seconds: 15 }, tone: "bad" });
    expect(translate("en", b!.key, b!.vars)).toContain("15 seconds");
    expect(translate("ms", b!.key, b!.vars)).toContain("15 saat");
  });

  it("counts how far the indexer trails the head", () => {
    expect(bannerFor({ ...ok, head: 200, indexedBlock: 150, indexer: "behind" }, false, 15)).toEqual({
      key: "banner.indexerBehind",
      vars: { blocks: 50 },
      tone: "warn",
    });
  });

  it("puts an unreachable app API first and does not show a stale answer then", () => {
    expect(bannerFor(ok, true, 15)).toEqual({ key: "banner.serverDown", vars: { seconds: 15 }, tone: "bad" });
    expect(bannerFor({ ...ok, head: 200, indexedBlock: 150, indexer: "behind" }, true, 15)?.key).toBe("banner.serverDown");
    expect(bannerFor(null, true, 15)?.key).toBe("banner.serverDown");
  });
});
