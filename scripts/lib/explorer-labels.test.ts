import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Every Markdown document links transactions and addresses with a short label such as [`0xa8440a…69954e`](…/tx/0x…).
 * The label must be the head and tail of the hash the link opens: a judge who compares the label with the explorer
 * must see the same characters. A hand-typed tail (a block number, a neighbouring hash) turns this red.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SKIP = new Set(["node_modules", ".git", "lib", "out", "cache", ".next"]);

const markdownFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP.has(name) ? [] : markdownFiles(path);
    return name.endsWith(".md") ? [path] : [];
  });

const LINK = /\[`(0x[0-9a-fA-F]+)…([0-9a-fA-F]+)`\]\(https?:\/\/[^)\s]+\/(?:tx|address)\/(0x[0-9a-fA-F]+)\)/g;

const docs = [
  ...["README.md", "README.ms.md", "CHANGELOG.md"].map((f) => join(ROOT, f)).filter((f) => {
    try {
      return statSync(f).isFile();
    } catch {
      return false;
    }
  }),
  ...markdownFiles(join(ROOT, "docs")),
];

const links = docs.flatMap((file) =>
  readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line, i) =>
      [...line.matchAll(LINK)].map((m) => ({
        at: `${relative(ROOT, file)}:${i + 1}`,
        head: m[1]!.toLowerCase(),
        tail: m[2]!.toLowerCase(),
        hash: m[3]!.toLowerCase(),
      })),
    ),
);

describe("explorer link labels in the Markdown documents", () => {
  it("finds labelled explorer links to check", () => {
    expect(links.length).toBeGreaterThanOrEqual(10);
  });

  it("labels each link with the head and tail of the hash it opens", () => {
    const wrong = links.filter((l) => !l.hash.startsWith(l.head) || !l.hash.endsWith(l.tail));
    expect(wrong.map((l) => `${l.at} ${l.head}…${l.tail} → ${l.hash}`)).toEqual([]);
  });
});
