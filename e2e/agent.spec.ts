import { expect, test, type Page } from "@playwright/test";
import { CONFIG, EN, GUEST_AMOUNT, amount, expectNoOverflow, shot, units, watchErrors } from "./helpers";

/**
 * Agent console (E2): the app runs with the scripted model (CAGAR_AGENT_LLM=scripted, local chains only), so every
 * other part is real: the demo owner's mandate through the relayer, the merchant 402 quote, the tool guard, the
 * relayer's simulation of HoldVault.authorizeByAgent, and MandateBook.revokeWithSig (relayed).
 *   1+2. No mandate: one click on Run creates the demo mandate (the card reads its terms from chain) and then runs the
 *      task under it (V3): a task inside the mandate books one hold, which shows as held under the mandate.
 *   3. A merchant outside it: the guard stops it; with the compromise switch on, the contract stops it by name.
 *   4. Revoke: the card says so, and the next run is stopped as MandateRevoked.
 */
const outsideId: string = CONFIG.merchants.find((m: { inDemoMandate: boolean }) => !m.inDemoMandate).id;
const outsideName: string = CONFIG.merchants.find((m: { id: string }) => m.id === outsideId).displayName;
const insideName: string = CONFIG.merchants.find((m: { inDemoMandate: boolean }) => m.inDemoMandate).displayName;
const a = EN.agent;

async function run(page: Page, task?: string) {
  if (task) await page.getByTestId("task-text").fill(task);
  await page.getByTestId("run-agent").click();
  await expect(page.getByTestId("run-busy")).toHaveCount(0, { timeout: 150_000 });
  return page.getByTestId("run");
}

test("a mandate lets the agent hold inside it, and the guard, the contract and a revoke stop the rest", async ({ page }, info) => {
  test.setTimeout(420_000);
  const noErrors = watchErrors(page);
  await page.goto("/agent");
  await expect(page.getByTestId("mandate")).toHaveAttribute("data-status", "none");
  await expect(page.getByTestId("need-mandate")).toBeVisible();
  await expect(page.getByTestId("run-agent")).toHaveText(a.task.createAndRun);
  await expectNoOverflow(page, "/agent empty");

  await page.getByTestId("preset-over").click();
  await expect(page.getByTestId("task-text")).toHaveValue(a.task.preset.over.text);
  await page.getByTestId("task-text").fill(`Book ${insideName} for this weekend.`);
  await page.getByTestId("run-agent").click();
  await expect(page.getByTestId("mandate-status")).toHaveText(a.mandate.active, { timeout: 90_000 });
  await expect(page.getByTestId("mandate")).not.toContainText(outsideName);
  const booked = page.getByTestId("run");
  await expect(booked).toHaveAttribute("data-outcome", "booked", { timeout: 150_000 });
  await expect(page.getByTestId("run-agent")).toHaveText(a.task.run);
  await expect(booked).toHaveAttribute("data-replay", "no");
  await expect(booked.getByTestId("booked")).toBeVisible();
  await expect(booked.getByTestId("run-receipt")).toBeVisible();
  await expect(page.getByTestId("mandate-in-use")).toContainText(amount(units(GUEST_AMOUNT)));
  await page.evaluate(() => window.scrollBy(0, 600));
  await expectNoOverflow(page, "/agent booked");
  await shot(page, info, "agent-en-booked");

  const guarded = await run(page, `Book ${outsideName}.`);
  await expect(guarded).toHaveAttribute("data-outcome", "blocked");
  await expect(guarded.getByTestId("blocked")).toHaveAttribute("data-by", "guard");
  await expect(guarded.getByTestId("blocked")).toHaveAttribute("data-name", "MerchantNotAllowed");

  await page.getByTestId("compromised").check({ force: true });
  const compromised = await run(page);
  await expect(compromised).toHaveAttribute("data-outcome", "blocked");
  await expect(compromised.getByTestId("blocked")).toHaveAttribute("data-by", "contract");
  await expect(compromised.getByTestId("blocked")).toHaveAttribute("data-name", "MerchantNotAllowed");
  await expect(compromised).toContainText(a.run.mode.compromised);
  await shot(page, info, "agent-en-contract");

  await page.getByTestId("mandate-revoke").click();
  await expect(page.getByTestId("mandate-status")).toHaveText(a.mandate.revoked, { timeout: 90_000 });
  await page.getByTestId("compromised").uncheck({ force: true });
  const revoked = await run(page, `Book ${insideName}.`);
  await expect(revoked).toHaveAttribute("data-outcome", "blocked");
  await expect(revoked.getByTestId("blocked")).toHaveAttribute("data-name", "MandateRevoked");
  await expect(page.getByTestId("mandate-create")).toBeVisible();
  await expectNoOverflow(page, "/agent revoked");
  await shot(page, info, "agent-en-revoked");
  noErrors();
});
