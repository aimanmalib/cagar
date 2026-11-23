// README screenshots from a running Cagar site (Chromium, 1440 px wide, English), so the images show the real chain.
//
//   node tools/readme-shots.mjs --base https://cagar.sasateguh.com --out docs/images \
//     [--receipt <holdId>] [--checkout <listing>]
//
// --receipt only reads: it opens /r/<holdId> and waits for the indexed events and the in-browser itemsHash check.
// --checkout places ONE demo guest hold (guestHold.amount for guestHold.holdSeconds; the site's keeper returns it)
// and captures the page once the hold is Confirmed. Prints JSON (files written, hold id, tx hash); exits 1 on failure.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    out: { type: "string", default: "docs/images" },
    receipt: { type: "string" },
    checkout: { type: "string" },
  },
});
if (!values.base) throw new Error("--base is required");
if (!values.receipt && !values.checkout) throw new Error("give --receipt <holdId> and/or --checkout <listing>");
if (values.receipt && !/^0x[0-9a-f]{64}$/i.test(values.receipt)) throw new Error("--receipt must be a 32-byte hold id");
const base = values.base.replace(/\/+$/, "");
mkdirSync(values.out, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-GB" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const result = { ok: false, site: base, files: [], errors };

const shoot = async (name) => {
  const file = join(values.out, name);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: file, fullPage: true });
  result.files.push(file);
};

try {
  if (values.checkout) {
    await page.goto(`${base}/stay/${values.checkout}`);
    const demo = page.getByTestId("use-demo");
    await demo.waitFor({ state: "visible", timeout: 30_000 });
    await page.waitForFunction(() => !document.querySelector("[data-testid=use-demo]")?.hasAttribute("disabled"), null, { timeout: 30_000 });
    await demo.click();
    await page.locator('[data-testid="tl-2"][data-state="done"]').waitFor({ timeout: 90_000 });
    result.txHash = await page.locator('[data-testid="tl-1"] a.hex').getAttribute("href");
    result.checkoutHold = await page.locator('[data-testid="hold-done"] a.btn').first().getAttribute("href");
    await shoot("checkout.png");
  }
  if (values.receipt) {
    await page.goto(`${base}/r/${values.receipt}`);
    await page.getByTestId("ev-HoldAuthorized").waitFor({ state: "visible", timeout: 90_000 });
    await page.waitForLoadState("networkidle");
    // Itemized lines exist only when the capture came with them; record whether the page verified them.
    result.linesVerified = await page.getByTestId("lines-check").first().getAttribute("data-verified", { timeout: 15_000 }).catch(() => null);
    await shoot("receipt.png");
  }
  result.ok = errors.length === 0;
} catch (err) {
  result.error = err instanceof Error ? err.message : String(err);
} finally {
  await browser.close();
}
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
