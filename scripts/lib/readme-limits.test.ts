import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The home page says its "What it does not do yet" list is the same list as the README's Limitations (ADR 0048). The
 * page renders `home.limits.items` from the locale files, so a limit added to or dropped from one side alone turns
 * this red.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function readmeLimits(readme: string): string[] {
  const section = readme.split(/^## Limitations\s*$/m)[1]?.split(/^(?:## |\*\*)/m)[0] ?? "";
  return section
    .split(/\n(?=- )/)
    .map((s) => s.trim())
    .filter((s) => s.startsWith("- "))
    .map((s) => s.slice(2).replace(/\s+/g, " "));
}

const items = (lang: "en" | "ms") =>
  (JSON.parse(read(`locales/${lang}.json`)) as { home: { limits: { items: Record<string, string> } } }).home.limits.items;

describe("README limitations on the home page", () => {
  const limits = readmeLimits(read("README.md"));

  it("has one home page item per README limitation, in both languages", () => {
    expect(limits.length).toBeGreaterThan(0);
    expect(Object.keys(items("en"))).toHaveLength(limits.length);
    expect(Object.keys(items("ms"))).toEqual(Object.keys(items("en")));
  });

  it("keeps the README order: each English item shares a distinctive word with the README line at its position", () => {
    const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{5,}/g) ?? []);
    const en = Object.entries(items("en"));
    const mismatched = en.flatMap(([key, text], i) => {
      const line = words(limits[i] ?? "");
      return [...words(text)].some((w) => line.has(w)) ? [] : [`${key} vs README "${(limits[i] ?? "").slice(0, 40)}"`];
    });
    expect(mismatched).toEqual([]);
  });

  it("reads every bullet of a multi-line section and stops at the next block", () => {
    const md = "## Limitations\n\n- One.\n- Two, wrapped\n  over a line.\n\n**Roadmap:** later.\n\n- Not a limit.\n";
    expect(readmeLimits(md)).toEqual(["One.", "Two, wrapped over a line."]);
  });
});
