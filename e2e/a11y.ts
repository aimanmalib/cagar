import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/**
 * Automated accessibility audit of one screen (ADR 0037): axe-core with the WCAG 2.1 A and AA rules, over the whole
 * page as it stands (after the screen's own ready check, so dynamic content is in). Any violation fails the test and
 * names the rule, its impact and the first offending elements, so the report says what to fix.
 *
 * Entrance animations (the hero lines rise from opacity .3) are awaited first: axe reads computed colours, so an audit
 * taken mid-animation measures half-faded text and fails color-contrast on a slow runner (ADR 0045). Infinite
 * animations (the live timeline dot) never settle and are skipped.
 *
 * The demo video's YouTube player (ADR 0048) is a third-party document we do not write: its iframe is left out of the
 * audit (THIRD_PARTY_FRAMES); pages.spec checks the iframe element itself has its title and the nocookie address.
 */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
export const THIRD_PARTY_FRAMES = [".demo-frame iframe"];

export async function settleAnimations(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((a) => a.playState !== "finished" && a.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(finite.map((a) => a.finished.catch(() => undefined)));
    return finite.length;
  });
}

export async function expectNoA11yViolations(page: Page, label: string): Promise<void> {
  await settleAnimations(page);
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).exclude(THIRD_PARTY_FRAMES).analyze();
  const found = violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`,
  );
  expect(found, `accessibility violations on ${label}`).toEqual([]);
}
