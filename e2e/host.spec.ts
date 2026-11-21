import { expect, test } from "@playwright/test";
import { CONFIG, GUEST_AMOUNT, LISTING, MERCHANT, amount, demoHold, expectNoOverflow, holdState, shot, units, watchErrors } from "./helpers";

const ITEMS: { id: string; amount: string }[] = CONFIG.captureItems.slice(0, 2);

/**
 * Host path (W3): a demo-guest hold appears on /host; the host charges two price-list lines, the indexer shows what is
 * left, Release returns the rest; the receipt proves the lines and /activity lists the events. Then the API refuses a
 * charge on the closed hold by its contract error name, and a line off the price list before any transaction.
 */
test("a host charges listed lines, releases the rest, and the API refuses what it must", async ({ page, request }, info) => {
  const noErrors = watchErrors(page);
  const holdId = await demoHold(request);
  await page.goto(`/host?m=${LISTING}`);
  const card = page.locator(`[data-testid="host-hold"][data-hold="${holdId}"]`);
  await expect(card).toBeVisible();
  const held = units(GUEST_AMOUNT);
  await expect(card.getByTestId("hold-left")).toHaveText(amount(held));
  await expect(card.getByTestId("capture")).toBeDisabled();

  for (const it of ITEMS) await card.getByTestId(`pick-${it.id}`).check();
  const charged = ITEMS.reduce((s, it) => s + units(it.amount), 0n);
  await expect(card.getByTestId("capture")).toContainText(amount(charged));
  await expectNoOverflow(page, "/host picked");
  await shot(page, info, "host-en-picked");
  await card.getByTestId("capture").click();
  const notice = page.getByTestId("host-notice");
  await expect(notice).toHaveAttribute("data-step", "confirmed", { timeout: 60_000 });
  await expect(card.getByTestId("hold-left")).toHaveText(amount(held - charged));
  await shot(page, info, "host-en-charged");
  await card.getByTestId("release").click();
  await expect(notice).toHaveAttribute("data-step", "confirmed", { timeout: 60_000 });
  await expect(card).toHaveCount(0);
  expect(holdState(holdId)).toEqual(["2", held.toString(), charged.toString(), (held - charged).toString()]);

  await page.goto(`/r/${holdId}`);
  await expect(page.getByTestId("lines-check")).toHaveCount(1);
  await expect(page.getByTestId("lines-check").first()).toHaveAttribute("data-verified", "yes");
  await expect(page.getByTestId("ev-Released")).toBeVisible();

  await page.goto("/activity");
  await expect(page.getByTestId("act-Captured").first()).toBeVisible();
  await expect(page.getByTestId("act-HoldAuthorized").first()).toContainText(MERCHANT.displayName);
  noErrors();

  const closed = await request.post(`/api/host/${LISTING}/capture`, { data: { holdId, items: [ITEMS[0].id] } });
  expect(closed.status()).toBe(422);
  expect((await closed.json()).revert).toBe("HoldClosed");
  const offList = await request.post(`/api/host/${LISTING}/capture`, { data: { holdId, items: ["not-on-the-list"] } });
  expect(offList.status()).toBe(400);
});
