import { expect, test, type Page } from "@playwright/test";
import { CONFIG, EN, ENGLISH_ONLY, LISTING, MS, expectNoOverflow, setLang, watchErrors } from "./helpers";

/**
 * The status banner when something is down (ADR 0011, U2 in the build plan), on every project (Chromium 1440,
 * WebKit iPhone 13, Chromium 320) and in both languages. GET /api/status is answered by the test, so the shared
 * chain keeps running for the other specs: an RPC that stopped answering, an indexer trailing the chain, and the
 * app's own API unreachable. When the real API answers again the banner goes away by itself.
 */
type Lang = "en" | "ms";
const SECONDS: number = CONFIG.web.statusPollSeconds;
const fill = (text: string, vars: Record<string, number>) => text.replace(/\{(\w+)\}/g, (m, k: string) => String(vars[k] ?? m));

async function fakeStatus(page: Page, body: Record<string, unknown> | "abort") {
  await page.route("**/api/status", (route) =>
    body === "abort" ? route.abort("connectionrefused") : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }),
  );
}

async function expectBanner(page: Page, lang: Lang, text: string, tone: "bad" | "warn", label: string) {
  const banner = page.getByTestId("status-banner");
  await expect(banner).toHaveText(text);
  await expect(banner).toHaveClass(new RegExp(`banner-${tone}`));
  await expect(banner).toHaveAttribute("role", "status");
  await page.evaluate(() => window.scrollBy(0, 600));
  await page.waitForTimeout(300);
  await expectNoOverflow(page, label);
  if (lang === "ms") {
    const body = await page.locator("body").innerText();
    expect(ENGLISH_ONLY.filter((s) => body.includes(s)), "English UI text on a Malay page").toEqual([]);
  }
}

for (const lang of ["en", "ms"] as Lang[]) {
  const d = lang === "en" ? EN : MS;
  test.describe(`status banner in ${lang}`, () => {
    test.beforeEach(async ({ page, baseURL }) => setLang(page, lang, baseURL!));

    test(`RPC down on the checkout (${lang})`, async ({ page }) => {
      const noErrors = watchErrors(page);
      await fakeStatus(page, { rpc: "down", head: null, indexedBlock: 100, indexer: "ok" });
      await page.goto(`/stay/${LISTING}`);
      await expectBanner(page, lang, fill(d.banner.rpcDown, { seconds: SECONDS }), "bad", `rpc down ${lang}`);
      noErrors();
    });

    test(`indexer behind on the activity page (${lang})`, async ({ page }) => {
      const noErrors = watchErrors(page);
      const lag = CONFIG.web.indexerLagBlocks + 13;
      await fakeStatus(page, { rpc: "up", head: 1000, indexedBlock: 1000 - lag, indexer: "behind" });
      await page.goto("/activity");
      await expectBanner(page, lang, fill(d.banner.indexerBehind, { blocks: lag }), "warn", `indexer behind ${lang}`);
      noErrors();
    });

    test(`app API unreachable, then back (${lang})`, async ({ page }) => {
      const noErrors = watchErrors(page);
      await fakeStatus(page, "abort");
      await page.goto("/");
      await expectBanner(page, lang, fill(d.banner.serverDown, { seconds: SECONDS }), "bad", `server down ${lang}`);
      await page.unroute("**/api/status");
      await expect(page.getByTestId("status-banner")).toHaveCount(0, { timeout: (SECONDS * 2 + 10) * 1000 });
      noErrors();
    });
  });
}
