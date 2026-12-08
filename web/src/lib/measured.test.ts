import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../../locales/en.json";
import ms from "../../../locales/ms.json";

/**
 * The home page's "Measured on Aevum" figures (home.measured in the locale files) must be the numbers recorded in
 * docs/TEST-RESULTS.md: the spending-budget vs hold-mandate totals and the compromised-mode injection drill on Aevum.
 * A figure edited in a locale file, or a new measurement in the results without the locales following, turns this red.
 */
const ROOT = join(__dirname, "../../..");
const results = readFileSync(join(ROOT, "docs/TEST-RESULTS.md"), "utf8");
const component = readFileSync(join(ROOT, "web/src/components/home/Measured.tsx"), "utf8");

/** The text of the `## ` section whose heading starts with `title`, up to the next `## ` heading. */
function section(title: string): string {
  const start = results.indexOf(`\n## ${title}`);
  expect(start, title).toBeGreaterThan(-1);
  const end = results.indexOf("\n## ", start + 1);
  return results.slice(start, end === -1 ? undefined : end);
}

/** Body rows (cells) of the first Markdown table after `from` in `text`. */
function tableRows(text: string, from = ""): string[][] {
  const lines = text.slice(text.indexOf(from)).split("\n");
  const first = lines.findIndex((l) => l.startsWith("|"));
  const table: string[] = [];
  for (const l of lines.slice(first)) {
    if (!l.startsWith("|")) break;
    table.push(l);
  }
  return table.slice(2).map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
}

/** GitHub's anchor for a heading: lower case, punctuation dropped, spaces to hyphens. */
const anchor = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-");

const budgetSection = section("Spending budget vs hold mandate");
const drillSection = section("Agent cycles and the injection drill on Aevum testnet");

describe("home page: Measured on Aevum", () => {
  it("shows the spending-budget and hold-mandate totals from the results table", () => {
    const total = budgetSection.match(/\*\*Total: budget: ([\d.]+) tUSD8 to the attacker; hold mandate: ([\d.]+)\.\*\*/);
    expect(total).not.toBeNull();
    const rows = tableRows(budgetSection, "| Drill variant |");
    expect(rows).toHaveLength(6);
    const budgetSum = rows.reduce((s, r) => s + Number(r[1]), 0);
    const mandateSum = rows.reduce((s, r) => s + Number(r[2]), 0);
    expect(budgetSum.toFixed(2)).toBe(total![1]);
    expect(String(mandateSum)).toBe(total![2]);
    for (const m of [en, ms]) {
      expect(m.home.measured.budget.value).toBe(total![1]);
      expect(m.home.measured.mandate.value).toBe(total![2]);
    }
  });

  it("shows the compromised-mode drill on Aevum as refused out of run", () => {
    const rows = tableRows(drillSection, "**Injection drill, compromised mode**");
    expect(rows.length).toBeGreaterThan(0);
    const refused = rows.filter((r) => r[3] === "0").length;
    for (const m of [en, ms]) expect(m.home.measured.drill.value).toBe(`${refused}/${rows.length}`);
  });

  it("links the results section by its heading anchor and keeps the figures out of the component", () => {
    const heading = budgetSection.split("\n")[1]!.replace(/^## /, "");
    expect(component).toContain(`docs/TEST-RESULTS.md#${anchor(heading)}`);
    for (const m of [en, ms]) {
      for (const v of [m.home.measured.budget.value, m.home.measured.mandate.value, m.home.measured.drill.value]) {
        if (v.length > 1) expect(component).not.toContain(v);
      }
    }
  });
});
