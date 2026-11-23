import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Automated accessibility audit of one screen (ADR 0037): axe-core with the WCAG 2.1 A and AA rules, over the whole
 * page as it stands (after the screen's own ready check, so dynamic content is in). Any violation fails the test and
 * names the rule, its impact and the first offending elements, so the report says what to fix.
 */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

export async function expectNoA11yViolations(page: Page, label: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  const found = violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`,
  );
  expect(found, `accessibility violations on ${label}`).toEqual([]);
}
