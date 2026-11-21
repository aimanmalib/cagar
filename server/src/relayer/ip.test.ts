import { describe, expect, it } from "vitest";
import { createIpResolver, parseIp } from "./ip";

// Frozen fixture ranges (one IPv4, one IPv6), not the configured Cloudflare list.
const resolver = createIpResolver({ trustedProxyHops: 1, cloudflareRanges: ["173.245.48.0/20", "2606:4700::/32"] });
const CF_PEER = "173.245.48.10";
const OTHER_PEER = "203.0.113.7";
const h = (init: Record<string, string>) => new Headers(init);

describe("parseIp", () => {
  it("reads IPv4, IPv6, compressed IPv6 and IPv4-mapped IPv6", () => {
    expect(parseIp("1.2.3.4")).toEqual({ value: 0x01020304n, width: 32 });
    expect(parseIp("::ffff:1.2.3.4")).toEqual({ value: 0x01020304n, width: 32 });
    expect(parseIp("2606:4700::1")?.value).toBe((0x26064700n << 96n) | 1n);
    expect(parseIp("[::1]")).toEqual({ value: 1n, width: 128 });
    expect(parseIp("not-an-ip")).toBeUndefined();
    expect(parseIp("1.2.3.4.5")).toBeUndefined();
  });
});

describe("clientIp", () => {
  it("trusts cf-connecting-ip when the peer is Cloudflare", () => {
    expect(resolver.clientIp(h({ "x-forwarded-for": CF_PEER, "cf-connecting-ip": "198.51.100.9" }))).toBe("198.51.100.9");
  });

  it("ignores a spoofed cf-connecting-ip from a peer outside Cloudflare", () => {
    expect(resolver.clientIp(h({ "x-forwarded-for": OTHER_PEER, "cf-connecting-ip": "198.51.100.9" }))).toBe(OTHER_PEER);
  });

  it("takes the entry our proxy appended, not a client-written first entry", () => {
    const spoofed = h({ "x-forwarded-for": `${CF_PEER}, ${OTHER_PEER}`, "cf-connecting-ip": "198.51.100.9" });
    expect(resolver.clientIp(spoofed)).toBe(OTHER_PEER);
  });

  it("falls back to the peer when Cloudflare's header is missing or garbage", () => {
    expect(resolver.clientIp(h({ "x-forwarded-for": CF_PEER }))).toBe(CF_PEER);
    expect(resolver.clientIp(h({ "x-forwarded-for": CF_PEER, "cf-connecting-ip": "x" }))).toBe(CF_PEER);
  });

  it("matches IPv6 Cloudflare peers and buckets IPv6 visitors by /64", () => {
    const headers = h({ "x-forwarded-for": "2606:4700:10::6816:1", "cf-connecting-ip": "2001:db8:1:2:aaaa::1" });
    expect(resolver.clientIp(headers)).toBe("2001:db8:1:2::/64");
  });

  it("uses the socket address with no proxy in front, and 'unknown' without one", () => {
    const direct = createIpResolver({ trustedProxyHops: 0, cloudflareRanges: ["173.245.48.0/20"] });
    expect(direct.clientIp(h({ "x-forwarded-for": "198.51.100.9" }), "::ffff:203.0.113.7")).toBe(OTHER_PEER);
    expect(direct.clientIp(h({}))).toBe("unknown");
    expect(resolver.clientIp(h({}))).toBe("unknown");
  });

  it("rejects a malformed range", () => {
    expect(() => createIpResolver({ trustedProxyHops: 1, cloudflareRanges: ["1.2.3.4/40"] })).toThrow(/Bad CIDR/);
  });
});
