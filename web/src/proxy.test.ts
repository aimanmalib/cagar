import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import cagar from "@config/cagar.json";
import { aevumTestnet, localAnvil } from "@aevum-kit/aevum";
import { newNonce, pagePolicy, rpcOrigins } from "./lib/csp";
import { config, proxy } from "./proxy";

const BASE = cagar.web.securityHeaders["Content-Security-Policy"];
const nonceOf = (policy: string | null) => /'nonce-([A-Za-z0-9+/=]+)'/.exec(policy ?? "")?.[1];

describe("page script policy (ADR 0034)", () => {
  it("adds the configured script-src with the nonce to the base policy, and eval only in dev", () => {
    expect(pagePolicy(cagar.web, "abc", false, null)).toBe(`${BASE}; ${cagar.web.scriptPolicy.replace("{nonce}", "abc")}`);
    expect(pagePolicy(cagar.web, "abc", true, null)).toMatch(new RegExp(`${cagar.web.scriptPolicyDevExtra}$`));
    expect(pagePolicy(cagar.web, "abc", false, null)).not.toMatch(/unsafe/);
  });

  it("lets pages call only their own server and the RPC origins (ADR 0035)", () => {
    const rpc = rpcOrigins([aevumTestnet, localAnvil, aevumTestnet]);
    expect(rpc).toEqual([new URL(aevumTestnet.rpcUrls.default.http[0]).origin, "http://127.0.0.1:8545"]);
    expect(pagePolicy(cagar.web, "abc", false, rpc)).toBe(
      `${BASE}; ${cagar.web.scriptPolicy.replace("{nonce}", "abc")}; ${cagar.web.connectPolicy.replace("{rpc}", rpc.join(" "))}`,
    );
  });

  it("makes a fresh 128-bit nonce each time", () => {
    const a = newNonce();
    expect(atob(a)).toHaveLength(16);
    expect(newNonce()).not.toBe(a);
  });

  it("puts the same nonce policy on the request Next renders with and on the answer, new per request", () => {
    const res = proxy(new NextRequest("http://localhost/stay/seri-pantai"));
    const sent = res.headers.get("Content-Security-Policy");
    expect(sent?.startsWith(`${BASE}; script-src `)).toBe(true);
    // The default build offers Aevum testnet only, without a WalletConnect id.
    expect(sent?.endsWith(`; connect-src 'self' ${new URL(aevumTestnet.rpcUrls.default.http[0]).origin}`)).toBe(true);
    // NextResponse.next({ request }) hands the rewritten request headers to Next under x-middleware-request-*.
    expect(res.headers.get("x-middleware-request-content-security-policy")).toBe(sent);
    expect(nonceOf(sent)).toBeTruthy();
    expect(nonceOf(proxy(new NextRequest("http://localhost/")).headers.get("Content-Security-Policy"))).not.toBe(nonceOf(sent));
  });

  it("leaves API answers, build assets and icons to the base policy", () => {
    const re = new RegExp(`^${config.matcher[0].source}$`);
    for (const page of ["/", "/stay/seri-pantai", "/r/0xabc", "/host", "/agent", "/docs", "/activity"]) expect(re.test(page), page).toBe(true);
    for (const other of ["/api/status", "/_next/static/chunks/a.js", "/favicon.ico", "/icon.png", "/opengraph-image.png"]) expect(re.test(other), other).toBe(false);
  });
});
