// Demo-video captures from a running Cagar site: every screen in the video is one of these real states.
//
//   node tools/video-shots.mjs --base https://cagar.sasateguh.com --out demo/video/assets/shots [--merchant seri-pantai]
//     [--item late-checkout] [--agent outside] [--only home,agent] [--hold <holdId> (receipt of an earlier run)]
//
// Chromium, 1280 CSS px wide at device scale 3 (3840 px images), English. One run walks one real lifecycle:
//   home      reads /
//   stay      reads /stay/<merchant>, then places ONE demo guest hold (guestHold.amount) and waits until it is Confirmed
//   host      on /host, ticks <item>, captures it (one real capture), then releases the rest (one real release)
//   receipt   reads /r/<holdId> once the indexer shows the release and the browser has checked the itemized lines
//   agent     on /agent, picks the <agent> task with "Assume the model is compromised" on and runs the agent once
// Writes <name>.png for each state and boxes.json (element boxes in CSS px of each capture, for the film's camera),
// prints JSON (files, hold id, tx links); exits 1 on failure. Spends test tokens only through the site's own demo keys.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    out: { type: "string", default: "demo/video/assets/shots" },
    merchant: { type: "string", default: "seri-pantai" },
    item: { type: "string", default: "late-checkout" },
    agent: { type: "string", default: "outside" },
    only: { type: "string" },
    hold: { type: "string" },
  },
});
if (!values.base) throw new Error("--base is required");
const base = values.base.replace(/\/+$/, "");
const steps = new Set((values.only ?? "home,stay,host,receipt,agent").split(","));
if (steps.has("host") && !steps.has("stay")) throw new Error("host needs the hold placed by stay");
mkdirSync(values.out, { recursive: true });

const CSS_WIDTH = 1280;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: CSS_WIDTH, height: 800 }, deviceScaleFactor: 3, locale: "en-GB" });
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const result = { ok: false, site: base, files: [], links: {}, errors, holdId: values.hold };
const boxes = {};

/** Bounding boxes (CSS px from the top of the page) of the given selectors, first match each. */
async function measure(named) {
  const out = {};
  for (const [key, sel] of Object.entries(named)) {
    const b = await page.locator(sel).first().boundingBox().catch(() => null);
    const y = await page.evaluate(() => window.scrollY);
    if (b) out[key] = { x: Math.round(b.x), y: Math.round(b.y + y), w: Math.round(b.width), h: Math.round(b.height) };
  }
  return out;
}

async function shoot(name, named = {}) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.fonts.ready);
  const file = join(values.out, `${name}.png`);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.screenshot({ path: file, fullPage: true });
  boxes[name] = { height, ...(await measure(named)) };
  result.files.push(file);
}

const tid = (id) => `[data-testid="${id}"]`;

try {
  if (steps.has("home")) {
    await page.goto(`${base}/`);
    await page.waitForLoadState("networkidle");
    await shoot("home", { hero: "main h1" });
  }
  if (steps.has("stay")) {
    await page.goto(`${base}/stay/${values.merchant}`);
    const demo = page.getByTestId("use-demo");
    await demo.waitFor({ state: "visible", timeout: 30_000 });
    await page.waitForFunction(() => !document.querySelector("[data-testid=use-demo]")?.hasAttribute("disabled"), null, { timeout: 30_000 });
    await shoot("stay", { pay: tid("use-demo") });
    await demo.click();
    await page.locator('[data-testid="tl-2"][data-state="done"]').waitFor({ timeout: 90_000 });
    result.links.hold = await page.locator('[data-testid="tl-1"] a.hex').getAttribute("href");
    const receipt = await page.locator('[data-testid="hold-done"] a.btn').first().getAttribute("href");
    result.holdId = receipt?.split("/").pop();
    await shoot("stay-done", { timeline: tid("tl-1"), done: tid("hold-done") });
  }
  if (steps.has("host")) {
    await page.goto(`${base}/host`);
    const card = page.locator(`${tid("host-hold")}[data-hold="${result.holdId}"]`);
    await card.waitFor({ state: "visible", timeout: 90_000 });
    await card.getByTestId(`pick-${values.item}`).check();
    const cardSel = `${tid("host-hold")}[data-hold="${result.holdId}"]`;
    await shoot("host-pick", { card: cardSel, capture: `${cardSel} ${tid("capture")}` });
    await card.getByTestId("capture").click();
    await page.locator(`${tid("host-notice")}[data-step="confirmed"]`).waitFor({ timeout: 120_000 });
    result.links.capture = await page.locator(`${tid("host-notice")} a.hex`).first().getAttribute("href").catch(() => null);
    await shoot("host-captured", { card: cardSel, notice: tid("host-notice"), release: `${cardSel} ${tid("release")}` });
    const captureLink = result.links.capture;
    await card.getByTestId("release").click();
    // The notice still shows the capture until the release confirms: wait for a different transaction link.
    await page.waitForFunction((prev) => {
      const n = document.querySelector('[data-testid="host-notice"][data-step="confirmed"] a.hex');
      return n && n.getAttribute("href") !== prev;
    }, captureLink, { timeout: 120_000 });
    result.links.release = await page.locator(`${tid("host-notice")} a.hex`).first().getAttribute("href").catch(() => null);
  }
  if (steps.has("receipt") && result.holdId) {
    await page.goto(`${base}/r/${result.holdId}`);
    await page.getByTestId("ev-Released").waitFor({ state: "visible", timeout: 120_000 });
    await page.locator(`${tid("lines-check")}[data-verified="yes"]`).first().waitFor({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    await shoot("receipt", { lines: tid("lines-check"), released: tid("ev-Released") });
  }
  if (steps.has("agent")) {
    await page.goto(`${base}/agent`);
    // The card shows "create" until the mandate has loaded, so give an existing mandate time to appear first.
    const active = page.locator(`${tid("mandate-status")}.pill-active`);
    const hasMandate = await active.waitFor({ state: "visible", timeout: 30_000 }).then(() => true, () => false);
    if (!hasMandate) {
      // No active demo mandate: register one (the owner signs a permit, the relayer submits it).
      await page.getByTestId("mandate-create").click();
      await page.locator(`${tid("mandate-status")}.pill-active`).waitFor({ state: "visible", timeout: 120_000 });
      result.links.mandate = "registered";
    }
    await page.getByTestId(`preset-${values.agent}`).click();
    await page.getByTestId("compromised").check({ force: true });
    await page.getByTestId("run-agent").click();
    await page.getByTestId("run-busy").waitFor({ state: "detached", timeout: 150_000 });
    await page.getByTestId("blocked").waitFor({ state: "visible", timeout: 150_000 });
    result.agentBlocked = {
      by: await page.getByTestId("blocked").getAttribute("data-by"),
      name: await page.getByTestId("blocked").getAttribute("data-name"),
    };
    await shoot("agent", { mandate: tid("mandate"), run: tid("run"), blocked: tid("blocked"), toggle: tid("compromised") });
  }
  result.ok = errors.length === 0;
} catch (err) {
  result.error = err instanceof Error ? err.message : String(err);
} finally {
  await browser.close();
  // Merge with boxes of earlier runs (--only), so a partial run keeps the other screens' boxes.
  const file = join(values.out, "boxes.json");
  const before = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  writeFileSync(file, `${JSON.stringify({ ...before, cssWidth: CSS_WIDTH, scale: 3, ...boxes }, null, 1)}\n`);
}
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
