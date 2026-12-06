import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A release is the newest `## [x.y.z] - YYYY-MM-DD` heading in CHANGELOG.md. Every workspace package and the MCP
 * server report that version, and the heading links resolve to the tag `vx.y.z`. These checks fail when a release is
 * written without bumping a package, or a package is bumped without a CHANGELOG entry.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const changelog = read("CHANGELOG.md");
const releases = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/gm)].map((m) => ({
  version: m[1]!,
  date: m[2]!,
}));
const latest = releases[0]?.version ?? "";

/** Package folders named by pnpm-workspace.yaml (`dir` or `dir/*`), plus the root. */
function workspacePackages(): string[] {
  const yaml = read("pnpm-workspace.yaml");
  const block = yaml.slice(yaml.indexOf("packages:"), yaml.search(/^\S(?!ackages:)/m) >>> 0);
  const globs = [...block.matchAll(/^\s+-\s+(\S+)$/gm)].map((m) => m[1]!);
  const dirs = globs.flatMap((g) =>
    g.endsWith("/*")
      ? readdirSync(join(ROOT, g.slice(0, -2)), { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => `${g.slice(0, -2)}/${d.name}`)
      : [g],
  );
  return [".", ...dirs].map((d) => join(d, "package.json")).filter((f) => existsSync(join(ROOT, f)));
}

describe("release version", () => {
  it("CHANGELOG has an Unreleased section above at least one dated release", () => {
    expect(changelog.indexOf("## [Unreleased]")).toBeGreaterThan(-1);
    expect(latest).not.toBe("");
    expect(changelog.indexOf("## [Unreleased]")).toBeLessThan(changelog.indexOf(`## [${latest}]`));
  });

  it("releases are listed newest first", () => {
    const dates = releases.map((r) => r.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("every workspace package is private and carries the latest release version", () => {
    const pkgs = workspacePackages();
    expect(pkgs.length).toBeGreaterThan(5);
    for (const f of pkgs) {
      const pkg = JSON.parse(read(f)) as { version?: string; private?: boolean };
      expect({ f, version: pkg.version, private: pkg.private }).toEqual({ f, version: latest, private: true });
    }
  });

  it("the MCP server reports the latest release version", () => {
    const src = read("packages/cagar-mcp/src/server.ts");
    expect(src.match(/SERVER_VERSION = "([^"]+)"/)?.[1]).toBe(latest);
  });

  it("each release heading and Unreleased link to their tags", () => {
    for (const { version } of releases) {
      expect(changelog).toMatch(new RegExp(`^\\[${version.replace(/\./g, "\\.")}\\]: \\S+/releases/tag/v${version}$`, "m"));
    }
    expect(changelog).toMatch(new RegExp(`^\\[Unreleased\\]: \\S+/compare/v${latest.replace(/\./g, "\\.")}\\.\\.\\.HEAD$`, "m"));
  });
});
