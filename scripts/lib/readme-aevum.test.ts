import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * "On Aevum testnet" in the README links contract addresses and transactions to the explorer. The addresses must be
 * the ones pinned in config/cagar.json, every transaction must be one recorded in docs/TEST-RESULTS.md, and the short
 * text of each link must belong to the hash it opens. A redeploy or a mistyped hash turns this red.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const config = JSON.parse(read("config/cagar.json")) as {
  networks: { aevum: { explorer: string; contracts: Record<string, string | number> } };
};
const aevum = config.networks.aevum;
const readme = read("README.md");
const results = read("docs/TEST-RESULTS.md").toLowerCase();
const explorerLinks = (kind: "address" | "tx") =>
  [...readme.matchAll(new RegExp(`\\[\`([^\`]+)\`\\]\\(${aevum.explorer.replace(/[.]/g, "\\.")}/${kind}/(0x[0-9a-fA-F]+)\\)`, "g"))].map(
    (m) => ({ text: m[1]!, hash: m[2]! }),
  );
const shortMatches = ({ text, hash }: { text: string; hash: string }) => {
  const [head, tail] = text.split("…");
  return Boolean(head && tail && hash.startsWith(head) && hash.endsWith(tail));
};

describe("README: Aevum testnet links", () => {
  it("links each pinned contract address and no other", () => {
    const pinned = ["merchantRegistry", "holdVault", "mandateBook"].map((k) => String(aevum.contracts[k]));
    const linked = explorerLinks("address");
    expect(linked.map((l) => l.hash).sort()).toEqual([...pinned].sort());
    expect(linked.filter((l) => !shortMatches(l))).toEqual([]);
  });

  it("links only transactions recorded in the test results, with matching short text", () => {
    const linked = explorerLinks("tx");
    expect(linked.length).toBeGreaterThanOrEqual(4);
    expect(linked.filter((l) => !/^0x[0-9a-f]{64}$/i.test(l.hash) || !results.includes(l.hash.toLowerCase()))).toEqual([]);
    expect(linked.filter((l) => !shortMatches(l))).toEqual([]);
  });
});
