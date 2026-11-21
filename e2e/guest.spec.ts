import { expect, test } from "@playwright/test";
import { CONFIG, GUEST_AMOUNT, LISTING, SYMBOL, captureOnChain, expectNoOverflow, shot, units, watchErrors } from "./helpers";

/**
 * Guest path (W2): /stay/<listing> -> "Use demo guest" -> Signed, Submitted, Confirmed -> /r/<holdId>; then two
 * captures by the merchant's capture key, one with price-list lines and one without, and the receipt's in-browser
 * hash check of each.
 */
test("a guest places a gasless hold and the receipt proves the captured lines", async ({ page }, info) => {
  const noErrors = watchErrors(page);
  await page.goto(`/stay/${LISTING}`);
  await expect(page.getByTestId("merchant-badge")).toContainText("Verified on chain");
  await expect(page.getByTestId("terms-max")).toContainText(`You can be charged at most ${GUEST_AMOUNT} ${SYMBOL}`);
  await expectNoOverflow(page, "/stay before");
  await shot(page, info, "stay-en-before");

  await page.getByTestId("use-demo").click();
  await expect(page.getByTestId("tl-2")).toHaveAttribute("data-state", "done", { timeout: 60_000 });
  await expect(page.getByTestId("tl-0")).toHaveAttribute("data-state", "done");
  await expect(page.getByTestId("tl-1")).toHaveAttribute("data-state", "done");
  await expect(page.getByTestId("tx-hash")).toBeVisible();
  await expect(page.getByTestId("hold-done")).toContainText(GUEST_AMOUNT);
  await expectNoOverflow(page, "/stay confirmed");
  await shot(page, info, "stay-en-confirmed");

  await page.getByRole("link", { name: "Open the receipt" }).click();
  await page.waitForURL(/\/r\/0x[0-9a-f]{64}$/);
  const holdId = page.url().split("/").pop()!;
  await expect(page.getByTestId("receipt-status")).toHaveText("Open");
  await expect(page.getByTestId("receipt-held")).toHaveText(GUEST_AMOUNT);
  await expect(page.getByTestId("ev-HoldAuthorized")).toBeVisible();

  const listed = CONFIG.captureItems.slice(0, 2).map((it: { label: { en: string }; amount: string }) => [it.label.en, units(it.amount)]);
  captureOnChain(holdId, listed);
  captureOnChain(holdId, [["Not on the price list", units(CONFIG.captureItems.at(-1).amount)]]);
  await page.reload();
  const checks = page.getByTestId("lines-check");
  await expect(checks).toHaveCount(2);
  await expect(checks.nth(0)).toHaveAttribute("data-verified", "yes");
  await expect(checks.nth(1)).toHaveAttribute("data-verified", "no");
  for (const [label] of listed) await expect(page.getByText(label, { exact: true })).toBeVisible();
  await expectNoOverflow(page, "/r with lines");
  await shot(page, info, "receipt-en-lines");
  noErrors();
});
