import { describe, expect, it } from "vitest";
import cagar from "@config/cagar.json";
import nextConfig from "../../next.config";
import { securityHeaderRules } from "./security-headers";

describe("security headers (ADR 0033)", () => {
  it("turns the config block into one Next rule for every path", () => {
    const [rule, ...rest] = securityHeaderRules({ "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" });
    expect(rest).toEqual([]);
    expect(rule.source).toBe("/:path*");
    expect(rule.headers).toEqual([
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ]);
  });

  it("is wired into next.config: every configured header is sent and the framework banner is off", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    const rules = await nextConfig.headers!();
    const sent = Object.fromEntries(rules.flatMap((r) => r.headers.map((h) => [h.key, h.value])));
    expect(sent).toEqual(cagar.web.securityHeaders);
    expect(rules.map((r) => r.source)).toEqual(["/:path*"]);
  });

});
