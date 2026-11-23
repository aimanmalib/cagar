// H5 (PRD §2, ADR 0026): the judge path in a real browser against a running Cagar site, without a wallet.
// Starts on /, counts every click until the receipt page shows the on-chain hold, and times the two waits a judge
// sees: "Use demo guest" -> Confirmed on the checkout, and the receipt page opening -> the indexed HoldAuthorized row.
// Uses one demo guest hold (guestHold.amount for guestHold.holdSeconds; the site's keeper returns it).
//
//   node tools/judge-path.mjs --base https://cagar.sasateguh.com [--engine webkit|chromium] [--out file.json]
//
// Prints JSON only; exits 1 when a step fails.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium, devices, webkit } from "@playwright/test";

const { values } = parseArgs({
  options: { base: { type: "string" }, engine: { type: "string", default: "webkit" }, out: { type: "string" } },
});
if (!values.base) throw new Error("--base is required");
const base = values.base.replace(/\/+$/, "");
const webkitPhone = values.engine === "webkit";
const browser = await (webkitPhone ? webkit : chromium).launch();
const context = await browser.newContext(
  webkitPhone ? { ...devices["iPhone 13"] } : { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

let clicks = 0;
const click = async (locator) => {
  clicks += 1;
  await locator.click();
};
const visible = (locator, timeout) => locator.waitFor({ state: "visible", timeout });

try {
  await page.goto(`${base}/`);
  await click(page.locator(".step-guest a.btn"));
  await page.waitForURL(/\/stay\//);
  await visible(page.getByTestId("use-demo"), 30_000);
  await page.waitForFunction(() => !document.querySelector("[data-testid=use-demo]")?.hasAttribute("disabled"), null, { timeout: 30_000 });
  const t0 = Date.now();
  await click(page.getByTestId("use-demo"));
  await page.locator('[data-testid="tl-2"][data-state="done"]').waitFor({ timeout: 90_000 });
  const confirmedMs = Date.now() - t0;
  // Local chains show the hash as text; a network with an explorer links to it instead.
  const txHash = await page.locator('[data-testid="tl-1"]').evaluate((el) => {
    const hex = /0x[0-9a-f]{64}/i;
    const a = el.querySelector("a.hex");
    return (a && a.getAttribute("href")?.match(hex)?.[0]) ?? el.querySelector("[title]")?.getAttribute("title") ?? null;
  });
  const t1 = Date.now();
  await click(page.locator('[data-testid="hold-done"] a.btn').first());
  await page.waitForURL(/\/r\/0x[0-9a-f]{64}$/);
  await visible(page.getByTestId("ev-HoldAuthorized"), 90_000);
  const receiptMs = Date.now() - t1;
  const holdId = page.url().split("/").pop();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  const result = {
    ok: errors.length === 0 && !overflow,
    site: base, engine: webkitPhone ? "webkit-iphone13" : "chromium-1440",
    clicksToReceipt: clicks, confirmedMs, receiptMs, totalMs: Date.now() - t0, holdId, txHash, overflow, errors,
  };
  console.log(JSON.stringify(result, null, 2));
  if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
  if (!result.ok) process.exitCode = 1;
} catch (err) {
  console.log(JSON.stringify({ ok: false, clicks, error: err instanceof Error ? err.message : String(err), errors }));
  process.exitCode = 1;
} finally {
  await browser.close();
}
