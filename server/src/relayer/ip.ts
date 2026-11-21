import { isIP } from "node:net";

/**
 * Who is calling, for rate limits (PRD D6).
 *
 * Clients can send any `X-Forwarded-For` or `cf-connecting-ip` they like, so neither is trusted on its own:
 * 1. The peer is the address that connected to us. Behind `trustedProxyHops` proxies of our own (traefik = 1),
 *    each appends the address it saw to X-Forwarded-For, so the peer is that many entries from the end.
 * 2. Only when the peer is inside Cloudflare's published ranges is `cf-connecting-ip` the visitor.
 *    Anyone else (a direct hit on the origin, a spoofed header) is limited by the peer address itself.
 */
export interface IpPolicy {
  trustedProxyHops: number;
  cloudflareRanges: readonly string[];
}

interface Cidr {
  bits: bigint;
  prefix: number;
  width: 32 | 128;
}

/** IPv4/IPv6 text → number and width. IPv4-mapped IPv6 (::ffff:1.2.3.4) becomes IPv4. Undefined = not an IP. */
export function parseIp(text: string): { value: bigint; width: 32 | 128 } | undefined {
  let ip = text.trim();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1]!;
  const kind = isIP(ip);
  if (kind === 4) {
    return { value: ip.split(".").reduce((acc, part) => (acc << 8n) | BigInt(Number(part)), 0n), width: 32 };
  }
  if (kind !== 6 || ip.includes("%")) return undefined;
  const [head = "", tail] = ip.split("::");
  const groups = (s: string) => (s === "" ? [] : s.split(":"));
  let left = groups(head);
  let right = tail === undefined ? [] : groups(tail);
  // A trailing dotted quad counts as two groups.
  const expand = (gs: string[]) =>
    gs.flatMap((g) => {
      if (!g.includes(".")) return [g];
      const v4 = parseIp(g)!.value;
      return [(v4 >> 16n).toString(16), (v4 & 0xffffn).toString(16)];
    });
  left = expand(left);
  right = expand(right);
  const missing = 8 - left.length - right.length;
  const all = tail === undefined ? left : [...left, ...Array<string>(missing).fill("0"), ...right];
  return { value: all.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n), width: 128 };
}

function parseCidr(range: string): Cidr {
  const [addr = "", len = ""] = range.split("/");
  const ip = parseIp(addr);
  const prefix = Number(len);
  if (!ip || !Number.isInteger(prefix) || prefix < 0 || prefix > ip.width) throw new Error(`Bad CIDR "${range}"`);
  const shift = BigInt(ip.width - prefix);
  return { bits: ip.value >> shift, prefix, width: ip.width };
}

function inRanges(ipText: string, ranges: readonly Cidr[]): boolean {
  const ip = parseIp(ipText);
  if (!ip) return false;
  return ranges.some((r) => r.width === ip.width && ip.value >> BigInt(r.width - r.prefix) === r.bits);
}

/** Normalised text form, so "::FFFF:1.2.3.4" and "1.2.3.4" share one rate-limit bucket. */
function canonical(ipText: string): string {
  const ip = parseIp(ipText);
  if (!ip) return "unknown";
  if (ip.width === 32) return [24n, 16n, 8n, 0n].map((s) => ((ip.value >> s) & 0xffn).toString()).join(".");
  // /64 is one IPv6 customer: limit the whole prefix, not each of its 2^64 addresses.
  const groups = [112n, 96n, 80n, 64n].map((s) => ((ip.value >> s) & 0xffffn).toString(16));
  return `${groups.join(":")}::/64`;
}

export function createIpResolver(policy: IpPolicy) {
  const cloudflare = policy.cloudflareRanges.map(parseCidr);

  /** The address that connected to the app (see the module note). `socketPeer` = the raw socket, when known. */
  function peerOf(headers: Headers, socketPeer?: string): string | undefined {
    if (policy.trustedProxyHops === 0) return socketPeer;
    const chain = (headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    return chain.at(-policy.trustedProxyHops);
  }

  /** Rate-limit key for a request: the visitor behind Cloudflare, otherwise the peer itself. */
  function clientIp(headers: Headers, socketPeer?: string): string {
    const peer = peerOf(headers, socketPeer);
    if (!peer || !parseIp(peer)) return "unknown";
    if (inRanges(peer, cloudflare)) {
      const visitor = headers.get("cf-connecting-ip")?.trim();
      if (visitor && parseIp(visitor)) return canonical(visitor);
    }
    return canonical(peer);
  }

  return { clientIp, isCloudflare: (ip: string) => inRanges(ip, cloudflare) };
}
