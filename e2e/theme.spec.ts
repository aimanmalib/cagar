import { expect, test, type Page } from "@playwright/test";
import { EN, MS, setLang, watchErrors } from "./helpers";

/**
 * The theme switch (ADR 0038): with no choice the page follows the system; a press picks the other theme, the choice
 * survives a reload because the server writes it on <html> (no flash, no inline script), and a choice beats the system.
 */
const scheme = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);

for (const [lang, d] of [["en", EN], ["ms", MS]] as const) {
  test(`theme switch keeps the visitor's choice (${lang})`, async ({ page, baseURL }) => {
    const noErrors = watchErrors(page);
    await setLang(page, lang, baseURL!);
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    const toggle = page.getByRole("button", { name: d.theme.dark, exact: true });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(await scheme(page)).toBe("light");
    const box = await toggle.boundingBox();
    expect(Math.min(box!.width, box!.height), "touch target").toBeGreaterThanOrEqual(44);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(await scheme(page)).toBe("dark");

    const res = await page.reload();
    expect((await res?.text()) ?? "", "server renders the choice").toMatch(/<html[^>]*data-tema="gelap"/);
    expect(await scheme(page)).toBe("dark");
    await expect(toggle).toHaveAttribute("aria-pressed", "true");

    // A light choice holds even when the system prefers dark.
    await toggle.click();
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    expect(await scheme(page)).toBe("light");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    noErrors();
  });
}
