/**
 * Per-request policy for pages (ADR 0034, 0035). The base policy (web.securityHeaders, ADR 0033) is sent on every
 * answer from next.config; pages get the same policy plus web.scriptPolicy with a fresh nonce, which Next reads back
 * from the request header and puts on its own inline scripts, and web.connectPolicy with the RPC origins.
 */
export interface PagePolicyConfig {
  securityHeaders: Record<string, string>;
  scriptPolicy: string;
  scriptPolicyDevExtra: string;
  connectPolicy: string;
}

/** 128 random bits, base64: the nonce must not be guessable by a page that injects markup. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

/** The distinct origins of the chains' default RPC URLs, the only hosts besides the page that the browser may call. */
export function rpcOrigins(chains: readonly { rpcUrls: { default: { http: readonly string[] } } }[]): string[] {
  return [...new Set(chains.flatMap((c) => c.rpcUrls.default.http.map((u) => new URL(u).origin)))];
}

/** rpc = null (a WalletConnect build, whose relay hosts are not pinned) leaves connect-src out. */
export function pagePolicy(web: PagePolicyConfig, nonce: string, dev: boolean, rpc: string[] | null): string {
  const base = web.securityHeaders["Content-Security-Policy"].replace(/;\s*$/, "");
  const script = web.scriptPolicy.replace("{nonce}", nonce) + (dev ? ` ${web.scriptPolicyDevExtra}` : "");
  const connect = rpc ? `; ${web.connectPolicy.replace("{rpc}", rpc.join(" ")).trim()}` : "";
  return `${base}; ${script}${connect}`;
}
