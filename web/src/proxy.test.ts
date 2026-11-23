import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import cagar from "@config/cagar.json";
import { newNonce, pagePolicy } from "./lib/csp";
import { config, proxy } from "./proxy";

const BASE = cagar.web.securityHeaders["Content-Security-Policy"];
const nonceOf = (policy: string | null) => /'nonce-([A-Za-z0-9+/=]+)'/.exec(policy ?? "")?.[1];

describe("page script policy (ADR 0034)", () => {
  it("adds the configured script-src with the nonce to the base policy, and eval only in dev", () => {
    expect(pagePolicy(cagar.web, "abc", false)).toBe(`${BASE}; ${cagar.web.scriptPolicy.replace("{nonce}", "abc")}`);
    expect(pagePolicy(cagar.web, "abc", true)).toMatch(new RegExp(`${cagar.web.scriptPolicyDevExtra}$`));
    expect(pagePolicy(cagar.web, "abc", false)).not.toMatch(/unsafe/);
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
