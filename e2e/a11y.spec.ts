import { expect, test } from "@playwright/test";
import { expectNoA11yViolations, settleAnimations } from "./a11y";
import { setLang } from "./helpers";

/**
 * The accessibility audit waits for entrance animations (ADR 0045). The hero lines rise from opacity .3 for ~1.2 s; an
 * audit started at once used to measure half-faded text and fail color-contrast on a slow runner. Here the audit runs
 * straight after the first paint, the worst moment, in the dark theme where the failure was seen. The failing run
 * caught the third line inside its start delay (held at opacity .3 by the backwards fill); here every entrance
 * animation waits SLOW_MS before it starts, longer than an axe run takes, so that moment is reproduced on any machine.
 */
const SLOW_MS = 10_000;
test.use({ bypassCSP: true });
test.beforeEach(async ({ page }) => {
  await page.addInitScript((ms) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = `.hero-line, .browser, .phone { animation-delay: ${ms}ms !important; }`;
      document.head.append(style);
    });
  }, SLOW_MS);
});

test("audit straight after load waits for the hero to settle (en, dark)", async ({ page, baseURL }) => {
  await setLang(page, "en", baseURL!);
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "no-preference" });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator(".hero-line").first()).toBeVisible();
  expect(await settleAnimations(page), "entrance animations were still running after load").toBeGreaterThan(0);
  const opacities = await page.locator(".hero-line").evaluateAll((els) => els.map((el) => getComputedStyle(el).opacity));
  expect(opacities.length).toBeGreaterThan(0);
  expect(opacities.every((o) => o === "1"), `hero line opacity after settle: ${opacities.join(", ")}`).toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".hero-line").first()).toBeVisible();
  await expectNoA11yViolations(page, "home en dark, audited at load");
});
