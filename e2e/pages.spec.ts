import { expect, request as requestApi, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./a11y";
import { CONFIG, EN, ENGLISH_ONLY, LISTING, MS, demoHold, expectNoOverflow, setLang, shot, watchErrors } from "./helpers";

/**
 * Every screen, in English and in Malay, light and dark (dark = the system preference, ADR 0038), on every project (Chromium 1440, WebKit iPhone 13, Chromium 320): the page
 * renders without uncaught errors, does not scroll sideways (checked after scrolling down), carries the chosen language
 * in <html lang> and the navigation, a Malay page shows no English UI text, and axe-core finds no WCAG 2.1 A/AA
 * violation (ADR 0037) — its contrast rule measures body text in both themes. One screenshot per screen and theme.
 */
type Lang = "en" | "ms";
type Theme = "light" | "dark";
type Dict = typeof EN;
type Screen = { name: string; path: (holdId: string) => string; ready: (page: Page, d: Dict) => Promise<void> };

const heading = async (page: Page) => expect(page.locator("main h1").first()).toBeVisible();
// The home page's step pictures (tools/step-shots.py) load and carry the alt text of the chosen language.
const STEP_IDS = ["guest", "host", "agent"] as const;
const homeReady = async (page: Page, d: Dict) => {
  await heading(page);
  const shots = page.locator(".step-shot");
  await expect(shots).toHaveCount(STEP_IDS.length);
  for (const [i, id] of STEP_IDS.entries()) {
    await shots.nth(i).scrollIntoViewIfNeeded();
    await expect(shots.nth(i)).toHaveAttribute("alt", d.home.steps[id].shot);
    await expect.poll(() => shots.nth(i).evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0))).toBeGreaterThan(0);
  }
  // "Under the hood" (ADR 0032): the three contracts of the deployment under test, and the SDK link from config.
  const contracts = page.getByTestId("hood-contracts").locator("li");
  await expect(contracts).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(contracts.nth(i)).toContainText(/0x[0-9a-fA-F]{40}/);
  await expect(page.getByRole("link", { name: d.home.hood.sdk.cta })).toHaveAttribute("href", CONFIG.web.sdkUrl);
  await expect(page.locator("main h2")).toHaveCount(4);
  await page.evaluate(() => window.scrollTo(0, 0));
};
const SCREENS: Screen[] = [
  { name: "home", path: () => "/", ready: homeReady },
  { name: "docs", path: () => "/docs", ready: heading },
  {
    name: "stay",
    path: () => `/stay/${LISTING}`,
    ready: (page, d) => expect(page.getByTestId("merchant-badge")).toContainText(d.stay.merchant.verified),
  },
  {
    name: "receipt",
    path: (holdId) => `/r/${holdId}`,
    ready: (page, d) => expect(page.getByTestId("receipt-status")).toHaveText(d.receipt.status.open),
  },
  {
    name: "receipt-bad-id",
    path: () => "/r/0x12",
    ready: (page, d) => expect(page.getByRole("status").filter({ hasText: d.receipt.badId })).toBeVisible(),
  },
  {
    name: "host",
    path: () => `/host?m=${LISTING}`,
    ready: async (page) => {
      await expect(page.getByTestId("host-hold").first()).toBeVisible();
      await page.getByTestId(`pick-${CONFIG.captureItems[0].id}`).first().check();
    },
  },
  { name: "agent", path: () => "/agent", ready: (page) => expect(page.getByTestId("mandate")).toBeVisible() },
  { name: "activity", path: () => "/activity", ready: (page) => expect(page.getByTestId("activity-feed")).toBeVisible() },
  { name: "not-found", path: () => "/no-such-page", ready: heading },
];

let openHold = "";
test.beforeAll(async ({ baseURL }) => {
  // An open hold, so /host shows a card with its form and /r shows a live receipt.
  const api = await requestApi.newContext({ baseURL });
  openHold = await demoHold(api);
  await api.dispose();
});

for (const [lang, theme] of (["en", "ms"] as Lang[]).flatMap((l) => (["light", "dark"] as Theme[]).map((t) => [l, t] as const))) {
  const d = lang === "en" ? EN : MS;
  test.describe(`screens in ${lang}, ${theme}`, () => {
    test.beforeEach(async ({ page, baseURL }) => {
      await setLang(page, lang, baseURL!);
      await page.emulateMedia({ colorScheme: theme });
    });
    for (const screen of SCREENS) {
      test(`${screen.name} (${lang}, ${theme})`, async ({ page }, info) => {
        const noErrors = watchErrors(page);
        const res = await page.goto(screen.path(openHold));
        // Security headers from config (ADR 0033), the per-request nonce script policy (ADR 0034) and the connect-src
        // with the RPC origins (ADR 0035); a policy that blocked the page would show up in noErrors().
        const csp = res?.headers()["content-security-policy"] ?? "";
        const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp)?.[1] ?? "";
        const rpc = /; connect-src 'self' (\S.*)$/.exec(csp)?.[1] ?? "";
        expect(csp).toBe(
          `${CONFIG.web.securityHeaders["Content-Security-Policy"]}; ${CONFIG.web.scriptPolicy.replace("{nonce}", nonce)}; ${CONFIG.web.connectPolicy.replace("{rpc}", rpc)}`,
        );
        expect(nonce).not.toBe("");
        for (const origin of rpc.split(" ")) expect(new URL(origin).origin, "connect-src lists RPC origins only").toBe(origin);
        const scripts = [...((await res?.text()) ?? "").matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
        expect(scripts.length).toBeGreaterThan(0);
        expect(scripts.filter((tag) => !tag.includes(`nonce="${nonce}"`)), "script tags without the nonce").toEqual([]);
        expect(res?.headers()["x-powered-by"]).toBeUndefined();
        await screen.ready(page, d);
        await expect(page.locator("html")).toHaveAttribute("lang", lang);
        // token.css sets color-scheme with the theme, so this proves the dark tokens are the ones in force.
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(theme);
        await expect(page.getByRole("navigation", { name: d.nav.main })).toContainText(d.nav.activity);
        // WebKit on a phone has no mouse wheel in Playwright: scroll the window instead.
        await page.evaluate(() => window.scrollBy(0, 600));
        await page.waitForTimeout(500);
        await expectNoOverflow(page, `${screen.name} ${lang} ${theme}`);
        if (lang === "ms") {
          const text = await page.locator("body").innerText();
          expect(ENGLISH_ONLY.filter((s) => text.includes(s)), "English UI text on a Malay page").toEqual([]);
        }
        await expectNoA11yViolations(page, `${screen.name} ${lang} ${theme}`);
        await shot(page, info, `${screen.name}-${lang}-${theme}`);
        noErrors();
      });
    }
  });
}
