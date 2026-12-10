import { execSync } from "node:child_process";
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

  it("README: each line link in 'Spending budget vs hold mandate' lands on a line naming its sentence's code", () => {
    const section = read("README.md").split("## Spending budget vs hold mandate")[1]!.split("\n## ")[0]!;
    const sentences = section.replace(/\n/g, " ").split(/\.\s+(?=[A-Z])/).filter((s) => s.includes("#L"));
    expect(sentences.length).toBeGreaterThanOrEqual(2);
    for (const sentence of sentences) {
      const names = [...sentence.matchAll(/`([^`:]+)`/g)].map((m) => m[1]!.toLowerCase());
      for (const m of sentence.matchAll(/\]\(([^)#]+)#L(\d+)\)/g)) {
        const line = read(m[1]!).split("\n")[Number(m[2]) - 1]?.toLowerCase() ?? "";
        expect(names.some((n) => line.includes(n)), `${m[1]}#L${m[2]} should contain one of ${names.join(", ")}: ${line.trim()}`).toBe(true);
      }
    }
  });
  it("README: each point in 'How this differs' links to the line its code names, and its named tests exist", () => {
    const section = read("README.md").split("### How this differs")[1]!.split("\n## ")[0]!;
    const points = section.split("\n").filter((l) => l.startsWith("- "));
    expect(points.length).toBe(4);
    const tests = execSync("git grep -h -o 'function test_[A-Za-z0-9_]*' -- contracts/test", { cwd: ROOT, encoding: "utf8" });
    for (const point of points) {
      const lineLinks = [...point.matchAll(/\[`([^`]+)`\]\(([^)#]+)#L(\d+)\)/g)];
      expect(lineLinks.length, point).toBeGreaterThanOrEqual(1);
      for (const [, name, file, n] of lineLinks) {
        const line = read(file!).split("\n")[Number(n) - 1] ?? "";
        expect(line.includes(name!), `${file}#L${n} should contain ${name}: ${line.trim()}`).toBe(true);
      }
      for (const [, name] of point.matchAll(/test `(test_[A-Za-z0-9_]+)`/g)) {
        expect(tests.includes(`function ${name}\n`) || tests.endsWith(`function ${name}`), `${name} in contracts/test`).toBe(true);
      }
    }
  });

  it("README: the three differences in 'Related entries in this challenge' each link to the line naming their code", () => {
    const section = read("README.md").split("## Related entries in this challenge")[1]!.split("\n## ")[0]!;
    const lineLinks = [...section.matchAll(/\[`([^`]+)`\]\(([^)#]+)#L(\d+)\)/g)];
    expect(lineLinks.map((m) => m[1])).toEqual(["authorizeWithReceive", "verifyReceipt", "releaseExpired"]);
    for (const [, name, file, n] of lineLinks) {
      const line = read(file!).split("\n")[Number(n) - 1] ?? "";
      expect(line.includes(`function ${name}`), `${file}#L${n} should declare ${name}: ${line.trim()}`).toBe(true);
    }
  });

  it("README: each line link in 'Building on Aevum: what we measured' lands on a line naming its row's code", () => {
    const section = read("README.md").split("## Building on Aevum: what we measured")[1]!.split("\n## ")[0]!;
    const rows = section.split("\n").filter((l) => l.startsWith("| ") && l.includes("#L"));
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for (const row of rows) {
      const cells = row.split("|");
      const names = [...cells.slice(1, -2).join("|").matchAll(/`([^`]+)`/g)].map((m) => m[1]!.toLowerCase());
      for (const m of cells.at(-2)!.matchAll(/\]\(([^)#]+)#L(\d+)\)/g)) {
        const line = read(m[1]!).split("\n")[Number(m[2]) - 1]?.toLowerCase() ?? "";
        expect(names.some((n) => line.includes(n)), `${m[1]}#L${m[2]} should contain one of ${names.join(", ")}: ${line.trim()}`).toBe(true);
      }
    }
  });

  it("README: the kit commits quoted in 'Building on Aevum' are full 40-character SHAs", () => {
    const section = read("README.md").split("## Building on Aevum: what we measured")[1]!.split("\n## ")[0]!;
    const shas = [...section.matchAll(/aevum-starter-kit\/commit\/([0-9a-f]+)\)/g)].map((m) => m[1]!);
    expect(shas.length).toBeGreaterThanOrEqual(2);
    for (const sha of shas) expect(sha).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("README sections kept in step with their source", () => {
  it("the architecture diagram is the first diagram in docs/ARCHITECTURE.md", () => {
    const firstDiagram = (doc: string) => read(doc).split("```mermaid\n")[1]?.split("```")[0];
    expect(firstDiagram("README.md")).toBeDefined();
    expect(firstDiagram("README.md")).toBe(firstDiagram("docs/ARCHITECTURE.md"));
  });

  it("the environment table names every variable in .env.example, and no other", () => {
    // Every assignment, plus the CAGAR_* overrides .env.example names only in a comment.
    const example = read(".env.example");
    const fromExample = new Set([...example.matchAll(/^([A-Z][A-Z0-9_]*)=/gm), ...example.matchAll(/\b(CAGAR_[A-Z_]+)\b/g)].map((m) => m[1]!));
    const section = read("README.md").split("### Environment")[1]!.split("\n## ")[0]!;
    const rows = section.split("\n").filter((l) => l.startsWith("| `"));
    const inTable = new Set(rows.flatMap((row) => expandRange([...row.split("|")[1]!.matchAll(/`([A-Z0-9_]+)`/g)].map((m) => m[1]!))));
    expect([...inTable].sort()).toEqual([...fromExample].sort());
  });

  it("expands a `X_1_Y` … `X_3_Y` range in the environment table", () => {
    expect(expandRange(["M_1_KEY", "M_3_KEY"])).toEqual(["M_1_KEY", "M_2_KEY", "M_3_KEY"]);
    expect(expandRange(["A", "B"])).toEqual(["A", "B"]);
  });
});

/** `M_1_KEY`, `M_3_KEY` (a range written with an ellipsis) → M_1_KEY, M_2_KEY, M_3_KEY; other names stay as they are. */
function expandRange(names: string[]): string[] {
  const [a, b] = names;
  const m = a && b && names.length === 2 ? /^(.*?_)(\d+)(_.*)$/.exec(a) : null;
  const end = m && b ? new RegExp(`^${m[1]}(\\d+)${m[3]}$`).exec(b) : null;
  if (!m || !end) return names;
  return Array.from({ length: Number(end[1]) - Number(m[2]) + 1 }, (_, i) => `${m[1]}${Number(m[2]) + i}${m[3]}`);
}
