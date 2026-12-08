import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../../locales/en.json";
import ms from "../../../locales/ms.json";
import { translate } from "./i18n";

/**
 * The hero's agent line and stolen-key totals (ADR 0055): the line is in both languages, the totals are the measured
 * figures from home.measured (never a second copy), and the link opens a forge test that exists in this repository.
 */
const ROOT = join(__dirname, "../../..");
const hero = readFileSync(join(ROOT, "web/src/components/home/Hero.tsx"), "utf8");

describe("hero agent line", () => {
  it("says the agent can place the deposit and never pay, in English and Malay", () => {
    expect(en.home.hero.agent).toBe("An AI agent can place the deposit. It can never pay anyone.");
    expect(ms.home.hero.agent).toMatch(/^Ejen AI boleh meletakkan deposit\. .*tidak boleh membayar/);
  });

  it("fills the stolen-key line from the measured figures, not from numbers of its own", () => {
    for (const m of [en, ms]) {
      expect(m.home.hero.proof).not.toMatch(/\d/);
      expect(m.home.hero.proof).toContain("{budget}");
      expect(m.home.hero.proof).toContain("{mandate}");
    }
    const line = translate("en", "home.hero.proof", { budget: en.home.measured.budget.value, mandate: en.home.measured.mandate.value, symbol: "tUSD8" });
    expect(line).toBe("Agent key stolen: the same six attacks took 15.00 tUSD8 from a spending budget, 0 from a hold mandate (test).");
  });

  it("links the line to a forge test that exists", () => {
    const path = hero.match(/const PROOF_TEST = "([^"]+)"/)?.[1];
    expect(path).toBe("contracts/test/compare/BudgetVsMandate.t.sol");
    expect(existsSync(join(ROOT, path!))).toBe(true);
    expect(hero).toContain("home.measured.budget.value");
  });
});
