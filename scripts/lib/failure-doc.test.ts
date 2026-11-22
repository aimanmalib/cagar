import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * docs/ARCHITECTURE.md "When something fails" lists every failure code the web app can show and the config keys
 * that bound each failure. These checks fail when a code is added without a row, or a row names a code, banner or
 * config key that no longer exists.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const doc = read("docs/ARCHITECTURE.md");
const start = doc.indexOf("## When something fails");
const rest = doc.slice(start + 1);
const next = rest.search(/^## /m);
const section = start < 0 ? "" : next < 0 ? rest : rest.slice(0, next);
const ticks = new Set([...section.matchAll(/`([^`]+)`/g)].map((m) => m[1]!));

const codesSource =
  read("web/src/lib/relay-errors.ts").match(
    /const CODES = \[([^\]]+)\]/,
  )?.[1] ?? "";
const codes = [...codesSource.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!);
const en = JSON.parse(read("locales/en.json")) as Record<
  string,
  Record<string, unknown>
>;
const config = JSON.parse(read("config/cagar.json")) as Record<string, unknown>;

function lookup(path: string, root: Record<string, unknown>): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (o, k) =>
        o && typeof o === "object"
          ? (o as Record<string, unknown>)[k]
          : undefined,
      root,
    );
}

describe("failure states documentation", () => {
  it("has the section", () => {
    expect(start).toBeGreaterThan(0);
    expect(codes.length).toBeGreaterThan(10);
  });

  it("names every failure code the web app translates", () => {
    expect(codes.filter((c) => !ticks.has(c))).toEqual([]);
  });

  it("names only codes and banners that exist", () => {
    const words = [...ticks].filter((t) => /^[a-z]+(_[a-z]+)*$/.test(t));
    expect(words.filter((w) => !codes.includes(w))).toEqual([]);
    const banners = [...ticks].filter((t) => t.startsWith("banner."));
    expect(banners.length).toBe(Object.keys(en.banner ?? {}).length);
    expect(banners.filter((b) => lookup(b, en) === undefined)).toEqual([]);
    expect(lookup("errors.code.generic", en)).toBeTypeOf("string");
  });

  it("names only config keys that exist", () => {
    const keys = [...ticks].filter((t) =>
      /^(web|relayer|indexer|keeper)\.[A-Za-z.]+$/.test(t),
    );
    expect(keys.length).toBeGreaterThan(5);
    expect(keys.filter((k) => lookup(k, config) === undefined)).toEqual([]);
  });
});
