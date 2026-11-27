import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The theme wiring (ADR 0038): token.css is imported ahead of the app's styles, every custom property the styles read is
 * defined, dark switches on the same selectors as token.css, and the self-hosted faces ship with their licences.
 */
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const STYLES = ["globals.css", "stay.css", "host.css", "agent.css"];
const defined = (css: string) => new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));

describe("theme tokens (ADR 0038)", () => {
  it("imports token.css before the app's styles", () => {
    const layout = read("layout.tsx");
    const order = ["./token.css", ...STYLES.map((f) => `./${f}`)].map((f) => layout.indexOf(`import "${f}"`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("defines every custom property the styles read", () => {
    const all = new Set([...defined(read("token.css")), ...STYLES.flatMap((f) => [...defined(read(f))]), "--font-figtree", "--font-geist-mono", "--w", "--state"]);
    const used = STYLES.flatMap((f) => [...read(f).matchAll(/var\((--[\w-]+)/g)].map((m) => `${f} ${m[1]}`));
    expect(used.filter((u) => !all.has(u.split(" ")[1]))).toEqual([]);
  });

  it("switches to dark with the same selectors as token.css, and every themed value names both a light and a dark value", () => {
    const css = read("globals.css");
    const flip = "--if-light: ; --if-dark: initial;";
    expect(css).toContain(":root { --if-light: initial; --if-dark: ; }");
    expect(css).toContain(`@media (prefers-color-scheme: dark) { :root:not([data-tema="terang"]) { ${flip} } }`);
    expect(css).toContain(`:root[data-tema="gelap"] { ${flip} }`);
    const themed = [...css.matchAll(/^\s*(--[\w-]+): (.*var\(--if-(?:light|dark).*);$/gm)];
    expect(themed.length).toBeGreaterThan(10);
    for (const [, name, value] of themed) expect(value, name).toMatch(/^var\(--if-light, .+\) var\(--if-dark, .+\)$/);
  });

  it("ships the self-hosted faces token.css names, with their SIL OFL licences", () => {
    const tokens = read("token.css");
    expect(tokens).toMatch(/--fon-paparan: Figtree/);
    expect(tokens).toMatch(/--fon-mono: "Geist Mono"/);
    for (const f of ["figtree-latin.woff2", "geist-mono-latin.woff2", "OFL-figtree.txt", "OFL-geist-mono.txt"]) {
      expect(existsSync(new URL(`fonts/${f}`, import.meta.url)), f).toBe(true);
    }
    expect(read("layout.tsx")).toMatch(/localFont\(\{ src: "\.\/fonts\/figtree-latin\.woff2"/);
  });
});
