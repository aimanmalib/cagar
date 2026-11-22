import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The README and the docs link to files, to headings and, in "Where Cagar uses Aevum", to exact lines. Code moves;
 * these checks fail when a link no longer lands where the text says.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DOCS = ["README.md", "docs/ARCHITECTURE.md", "docs/API.md", "SECURITY.md", "CONTRIBUTING.md"];

const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens. */
const slug = (heading: string) =>
  heading.trim().toLowerCase().replace(/[`*]/g, "").replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");

function links(text: string): string[] {
  const out = [...text.matchAll(/\]\(([^)\s]+)\)/g), ...text.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!);
  return out.filter((l) => !/^[a-z]+:/i.test(l));
}

describe("documentation links", () => {
  for (const doc of DOCS) {
    it(`${doc}: every relative link and anchor resolves`, () => {
      const text = read(doc);
      const anchors = new Set([...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1]!)));
      const broken: string[] = [];
      for (const link of links(text)) {
        const [path, hash] = link.split("#") as [string, string | undefined];
        if (path === "") {
          if (!anchors.has(hash!)) broken.push(link);
          continue;
        }
        if (!existsSync(join(ROOT, dirname(doc), decodeURI(path)))) broken.push(link);
      }
      expect(broken).toEqual([]);
    });
  }

  it("README: each line link in 'Where Cagar uses Aevum' lands on a line naming what the row says", () => {
    const text = read("README.md");
    const section = text.split("## Where Cagar uses Aevum")[1]!.split("\n## ")[0]!;
    const rows = section.split("\n").filter((l) => l.startsWith("| ") && l.includes("#L"));
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const row of rows) {
      const what = row.split("|")[1]!;
      const names = [...what.matchAll(/`([^`]+)`/g)].map((m) => m[1]!.toLowerCase());
      for (const m of row.matchAll(/\]\(([^)#]+)#L(\d+)\)/g)) {
        const line = read(m[1]!).split("\n")[Number(m[2]) - 1]?.toLowerCase() ?? "";
        expect(names.some((n) => line.includes(n)), `${m[1]}#L${m[2]} should contain one of ${names.join(", ")}: ${line.trim()}`).toBe(true);
      }
    }
  });
});
