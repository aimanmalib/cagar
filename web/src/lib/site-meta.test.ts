import { describe, expect, it } from "vitest";
import { siteMetadata, siteOrigin } from "./site-meta";

const h = (o: Record<string, string>) => new Headers(o);

describe("siteOrigin", () => {
  it("uses the proxy's host and scheme", () => {
    expect(siteOrigin(h({ host: "internal:3000", "x-forwarded-host": "cagar.example", "x-forwarded-proto": "https" }))?.origin).toBe("https://cagar.example");
  });
  it("serves localhost over http without a proxy, other hosts over https", () => {
    expect(siteOrigin(h({ host: "localhost:3004" }))?.origin).toBe("http://localhost:3004");
    expect(siteOrigin(h({ host: "cagar.example" }))?.origin).toBe("https://cagar.example");
  });
  it("ignores a host that is not a host name", () => {
    expect(siteOrigin(h({ host: "evil.example/path?x" }))).toBeUndefined();
    expect(siteOrigin(h({}))).toBeUndefined();
  });
});

describe("siteMetadata", () => {
  it("sets the share title, a large-image twitter card and the page language", () => {
    const m = siteMetadata({ title: "T", description: "D", lang: "ms" }, new URL("https://cagar.example"));
    expect(String(m.metadataBase)).toBe("https://cagar.example/");
    expect(m.openGraph).toMatchObject({ title: "T", description: "D", locale: "ms_MY" });
    expect(m.twitter).toMatchObject({ card: "summary_large_image" });
  });
});
