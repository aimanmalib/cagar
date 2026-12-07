/**
 * Times the live demo walkthrough step by step, the way a presenter runs it, in Chromium at 1440 × 900:
 *   home     open / until the hero's "Place a demo deposit" shows
 *   stay     click it until the stay shows its merchant as verified on chain and the page is idle
 *   hold     "Use demo guest" until the timeline reaches Confirmed
 *   receipt  "Open the receipt" until the receipt reads the hold from chain
 *   host     open /host until that hold's card shows
 *   capture  charge the first price-list line until the host notice is confirmed
 *   release  release the rest until the card leaves the board
 *   agent    open /agent until the mandate card has loaded and the page is idle (hydrated)
 *   mandate  create the demo owner's mandate (relayed) until it reads Active
 *   attack   compromised model, merchant outside the mandate, until the contract refuses it
 *   revoke   revoke (relayed) until the card reads Revoked
 * Each step is ms from the action to what the audience sees. `--runs` walkthroughs; the summary is each step's median
 * over the runs that finished that step.
 * Every run moves testnet tUSD8 the way the demo does (one hold, one line captured, the rest released, one model call),
 * so keep runs low: the site caps holds, agent runs and mandates per visitor per day (config/cagar.json).
 *
 *   pnpm --filter @cagar/scripts exec tsx demo-timing.ts [--base https://cagar.sasateguh.com] [--runs 3] [--part all|guest|agent]
 *     [--out f.json]
 * `--part guest` stops after release, `--part agent` starts at /agent, so each half can be measured within its own cap.
 *
 * Reads no key. Prints step timings, hold ids and the outcome only.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium, expect, type Page } from "@playwright/test";
import { median } from "./lib/measure";

const { values } = parseArgs({
  options: {
    base: { type: "string", default: "https://cagar.sasateguh.com" },
    runs: { type: "string", default: "3" },
    out: { type: "string" },
    part: { type: "string", default: "all" },
  },
});
const root = new URL("..", import.meta.url);
const read = (file: string) =>
  JSON.parse(readFileSync(new URL(file, root), "utf8"));
const config = read("config/cagar.json");
const en = read("locales/en.json");
const listing: string = config.agent.listings[0].id;
const item: { id: string } = config.captureItems[0];
const STEP_MS = 150_000;
const see = expect.configure({ timeout: STEP_MS });

const STEPS = [
  "home",
  "stay",
  "hold",
  "receipt",
  "host",
  "capture",
  "release",
  "agent",
  "mandate",
  "attack",
  "revoke",
] as const;
type Step = (typeof STEPS)[number];
type Run = {
  ok: boolean;
  holdId?: string;
  error?: string;
  ms: Partial<Record<Step, number>>;
};

async function walk(page: Page, run: Run): Promise<void> {
  const step = async (
    name: Step,
    act: () => Promise<unknown>,
    seen: () => Promise<unknown>,
  ) => {
    const t = performance.now();
    await act();
    await seen();
    run.ms[name] = Math.round(performance.now() - t);
  };
  const part = values.part!;
  if (part !== "agent") await walkGuest(page, run, step);
  if (part !== "guest") await walkAgent(page, step);
}

type Timer = (
  name: Step,
  act: () => Promise<unknown>,
  seen: () => Promise<unknown>,
) => Promise<void>;

async function walkGuest(page: Page, run: Run, step: Timer): Promise<void> {
  const start = page.getByRole("link", { name: en.home.hero.start }).first();
  await step(
    "home",
    () => page.goto("/"),
    () => see(start).toBeVisible(),
  );
  await step(
    "stay",
    () => start.click(),
    async () => {
      await see(page.getByTestId("merchant-badge")).toBeVisible();
      await page.waitForLoadState("networkidle");
    },
  );
  await step(
    "hold",
    () => page.getByTestId("use-demo").click(),
    () => see(page.getByTestId("tl-2")).toHaveAttribute("data-state", "done"),
  );
  await step(
    "receipt",
    () => page.getByRole("link", { name: en.stay.done.receipt }).click(),
    () => see(page.getByTestId("receipt-status")).toBeVisible(),
  );
  run.holdId = page.url().split("/").pop();
  const card = page.locator(
    `[data-testid="host-hold"][data-hold="${run.holdId}"]`,
  );
  await step(
    "host",
    () => page.goto(`/host?m=${listing}`),
    () => see(card).toBeVisible(),
  );
  const notice = page.getByTestId("host-notice");
  await card.getByTestId(`pick-${item.id}`).check();
  await step(
    "capture",
    () => card.getByTestId("capture").click(),
    () => see(notice).toHaveAttribute("data-step", "confirmed"),
  );
  await step(
    "release",
    () => card.getByTestId("release").click(),
    () => see(card).toHaveCount(0),
  );
}

async function walkAgent(page: Page, step: Timer): Promise<void> {
  const status = page.getByTestId("mandate-status");
  await step(
    "agent",
    () => page.goto("/agent"),
    async () => {
      // The card is server-rendered: a click before hydration does nothing, so the step ends when the page is idle.
      await see(page.getByTestId("mandate")).toBeVisible();
      await page.waitForLoadState("networkidle");
    },
  );
  if (
    (await page.getByTestId("mandate").getAttribute("data-status")) === "active"
  )
    throw new Error("a mandate is already active");
  await step(
    "mandate",
    () => page.getByTestId("mandate-create").click(),
    () => see(status).toHaveText(en.agent.mandate.active),
  );
  await page.getByTestId("preset-outside").click();
  await page.getByTestId("compromised").check({ force: true });
  const result = page.getByTestId("run");
  await step(
    "attack",
    () => page.getByTestId("run-agent").click(),
    () =>
      see(result.getByTestId("blocked")).toHaveAttribute("data-by", "contract"),
  );
  await step(
    "revoke",
    () => page.getByTestId("mandate-revoke").click(),
    () => see(status).toHaveText(en.agent.mandate.revoked),
  );
}

async function main(): Promise<void> {
  const runs: Run[] = [];
  const browser = await chromium.launch();
  try {
    for (let i = 0; i < Number(values.runs); i++) {
      const context = await browser.newContext({
        baseURL: values.base,
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      page.setDefaultTimeout(STEP_MS);
      // A refused POST (a per-visitor cap answers 429) names the failure instead of a bare timeout.
      page.on("response", (r) => {
        if (r.request().method() !== "GET" && r.status() >= 400)
          console.log(`  ${r.status()} ${new URL(r.url()).pathname}`);
      });
      const run: Run = { ok: false, ms: {} };
      try {
        await walk(page, run);
        run.ok = true;
      } catch (e) {
        run.error = String(e instanceof Error ? e.message : e).split("\n")[0];
      }
      await context.close();
      runs.push(run);
      console.log(
        `run ${i + 1}: ${run.ok ? "ok" : `failed (${run.error})`} ${JSON.stringify(run.ms)}`,
      );
    }
  } finally {
    await browser.close();
  }
  const done = runs.filter((r) => r.ok);
  // A step's time counts whenever that step finished, also in a run that stopped later (a cap, a slow chain).
  const samples = Object.fromEntries(
    STEPS.map((s) => [
      s,
      runs.flatMap((r) => (r.ms[s] === undefined ? [] : [r.ms[s]!])),
    ]),
  );
  const medianMs = Object.fromEntries(
    STEPS.map((s) => [
      s,
      samples[s]!.length ? Math.round(median(samples[s]!)) : null,
    ]),
  );
  const n = Object.fromEntries(STEPS.map((s) => [s, samples[s]!.length]));
  const report = {
    measuredAt: new Date().toISOString(),
    base: values.base,
    part: values.part,
    viewport: "chromium 1440x900",
    runs,
    okRuns: done.length,
    n,
    medianMs,
  };
  console.log(
    `median ms (samples ${JSON.stringify(n)}): ${JSON.stringify(medianMs)}`,
  );
  if (values.out)
    writeFileSync(values.out, JSON.stringify(report, null, 2) + "\n");
  if (done.length === 0) process.exitCode = 1;
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href
)
  await main();
