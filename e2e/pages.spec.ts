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
// The home page's step pictures (tools/step-shots.py) load and carry the alt text of the chosen language. They load
// eagerly (ADR 0053), so a judge scrolling fast never meets an empty box.
const STEP_IDS = ["guest", "host", "agent"] as const;
const homeReady = async (page: Page, d: Dict) => {
  await heading(page);
  const shots = page.locator(".step-shot");
  await expect(shots).toHaveCount(STEP_IDS.length);
  for (const [i, id] of STEP_IDS.entries()) {
    await expect(shots.nth(i)).toHaveAttribute("loading", "eager");
    await shots.nth(i).scrollIntoViewIfNeeded();
    await expect(shots.nth(i)).toHaveAttribute("alt", d.home.steps[id].shot);
    await expect.poll(() => shots.nth(i).evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0))).toBeGreaterThan(0);
  }
  // "Under the hood" (ADR 0032): the three contracts of the deployment under test, and the SDK link from config.
  const contracts = page.getByTestId("hood-contracts").locator("li");
  await expect(contracts).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(contracts.nth(i)).toContainText(/0x[0-9a-fA-F]{40}/);
  await expect(page.getByRole("link", { name: d.home.hood.sdk.cta })).toHaveAttribute("href", CONFIG.web.sdkUrl);
  // ADR 0039: the product in a browser frame and a phone frame (real captures, alt text in the chosen language), the
  // live slot in a data state, every question opens without sideways scrolling, and the story has its seven sections (eight with the limits).
  const frames = page.locator("[data-frame]");
  await expect(frames).toHaveCount(2);
  for (const [i, key] of (["browserAlt", "phoneAlt"] as const).entries()) {
    const img = frames.nth(i).locator("img.shot:visible");
    await expect(img).toHaveCount(1);
    expect(await img.getAttribute("alt")).toContain(d.home.hero[key].split("{")[0]);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : 0))).toBeGreaterThan(0);
  }
  await expect(page.getByTestId("live")).toHaveAttribute("data-status", /^(ada|kosong)$/);
  const faq = page.locator(".faq-list details");
  expect(await faq.count()).toBeGreaterThanOrEqual(5);
  for (const item of await faq.all()) await item.locator("summary").click();
  await expect(page.locator(".faq-list details[open]")).toHaveCount(await faq.count());
  await expectNoOverflow(page, "home with every question open");
  // ADR 0048: the slides and source links from config, the README's limits in the chosen language, and the nav on one
  // line at every width (links that do not fit scroll inside the bar).
  await expect(page.getByRole("link", { name: d.home.hero.deck })).toHaveAttribute("href", CONFIG.web.deckUrl);
  await expect(page.getByRole("link", { name: d.home.hero.source })).toHaveAttribute("href", CONFIG.web.repoUrl);
  // ADR 0055: the agent line and the stolen-key totals sit in the hero, the totals linking to their forge test.
  await expect(page.getByTestId("hero-agent")).toHaveText(d.home.hero.agent);
  await expect(page.getByTestId("hero-proof")).toContainText(d.home.measured.budget.value);
  await expect(page.getByTestId("hero-proof").locator("a")).toHaveAttribute("href", `${CONFIG.web.repoUrl}/blob/main/contracts/test/compare/BudgetVsMandate.t.sol`);
  await expect(page.locator(".limits-list li")).toHaveCount(Object.keys(d.home.limits.items).length);
  await expect(page.locator(".limits-list li").first()).toHaveText(Object.values(d.home.limits.items as Record<string, string>)[0]);
  const rows = await page.locator(".nav a").evaluateAll((links) => new Set(links.map((a) => (a as HTMLElement).offsetTop)).size);
  expect(rows, "nav links on one line").toBe(1);
  // ADR 0056: a YouTube video shows the product poster and loads nothing from YouTube until it is pressed.
  const player = page.locator(".demo-frame iframe");
  const poster = page.getByTestId("video-poster");
  if (await poster.count()) {
    await expect(player).toHaveCount(0);
    await expect(poster).toHaveText(d.home.demo.play);
    // The poster image loads lazily: bring it into view, then it must have drawn a real picture.
    await poster.scrollIntoViewIfNeeded();
    await expect.poll(() => poster.locator("img").evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await poster.click();
    await expect(poster).toHaveCount(0);
    await expect(player).toHaveAttribute("src", /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?.*autoplay=1/);
  }
  if (await player.count()) await expect(player).toHaveAttribute("title", d.home.demo.video);
  // The measured attack totals after the three steps, in the chosen language, with the results link.
  const measured = page.getByTestId("measured");
  await expect(measured.locator("h2")).toHaveText(d.home.measured.title);
  await expect(page.getByTestId("measured-budget").locator("dd")).toHaveText(d.home.measured.budget.value);
  await expect(page.getByTestId("measured-mandate").locator("dd")).toHaveText(d.home.measured.mandate.value);
  await expect(measured.getByRole("link", { name: d.home.measured.link })).toHaveAttribute("href", /\/docs\/TEST-RESULTS\.md#/);
  await expect(page.locator("main h2")).toHaveCount(8);
  await page.evaluate(() => window.scrollTo(0, 0));
  // ADR 0053 (over ADR 0049): the problem comes straight after the hero, then the demo; on a phone the lede and the main
  // button are on the first screen, before the device frames; a nav that scrolls marks its hidden end and shows the chevron.
  await expect(page.locator("main > section").nth(1)).toHaveClass(/\bproblem\b/);
  await expect(page.locator("main > section").nth(2)).toHaveClass(/\bdemo\b/);
  const viewport = page.viewportSize()!;
  if (viewport.width <= 430) {
    const box = (sel: string) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const [lede, cta, stage] = [await box(".hero-lede"), await box(".hero .actions .btn"), await box(".stage")];
    const [agent, proof, strip] = [await box(".hero-agent"), await box(".hero-proof"), await box(".hero-strip")];
    expect(strip.height, "the product strip shows on a phone").toBeGreaterThan(0);
    // PH7 P3: a segment shows its word and amount only where they fit; nothing in the bar is cut, and the bar is named.
    const cut = await page.locator(".strip-seg").evaluateAll((segs) =>
      segs.flatMap((seg) => {
        const s = seg.getBoundingClientRect();
        return [...seg.children].flatMap((el) => {
          const r = el.getBoundingClientRect();
          const shown = r.top < s.bottom - 1 && r.bottom > s.top + 1;
          return shown && (r.left < s.left - 1 || r.right > s.right + 1 || el.scrollWidth > el.clientWidth + 1) ? [el.textContent] : [];
        });
      }),
    );
    expect(cut, "strip text cut at the segment edge").toEqual([]);
    expect(await page.locator(".strip-bar").getAttribute("aria-label")).toContain(d.home.slip.charged);
    expect(strip.bottom, "product strip on the first screen").toBeLessThanOrEqual(viewport.height);
    expect(lede.bottom, "lede on the first screen").toBeLessThanOrEqual(viewport.height);
    expect(agent.bottom, "agent line on the first screen").toBeLessThanOrEqual(viewport.height);
    expect(proof.bottom, "stolen-key totals on the first screen").toBeLessThanOrEqual(viewport.height);
    expect(cta.bottom, "main button on the first screen").toBeLessThanOrEqual(viewport.height);
    expect(cta.bottom, "main button before the device frames").toBeLessThanOrEqual(stage.top);
  } else if (viewport.width >= 960) {
    await expect(page.getByTestId("hero-strip"), "desktop shows the device stage instead").toBeHidden();
  }
  const bar = page.locator(".nav");
  if (await bar.evaluate((el) => el.scrollWidth > el.clientWidth + 1)) {
    await expect(page.locator(".nav-wrap")).toHaveAttribute("data-edge", /^(end|both)$/);
    await expect(page.locator(".nav-more")).toBeVisible();
    await bar.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await expect(page.locator(".nav-wrap")).toHaveAttribute("data-edge", "start");
    await expect(page.locator(".nav-more")).toBeHidden();
    await bar.evaluate((el) => el.scrollTo({ left: 0 }));
  } else {
    await expect(page.locator(".nav-more")).toBeHidden();
  }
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

// The live slot's other states, forced with ?keadaan= (ADR 0039): each one is designed, says what it means, and the
// hero line says the same thing.
test.describe("home live slot states", () => {
  for (const [state, key] of [["kosong", "empty"], ["ralat", "error"]] as const) {
    test(`${state} state`, async ({ page, baseURL }) => {
      await setLang(page, "en", baseURL!);
      await page.goto(`/?keadaan=${state}`);
      const live = page.getByTestId("live");
      await expect(live).toHaveAttribute("data-status", state);
      await expect(live).toContainText(EN.home.live[key]);
      await expect(page.locator(".pulse-line")).toContainText(EN.home.live[key]);
      await expectNoOverflow(page, `home ${state}`);
    });
  }
});
