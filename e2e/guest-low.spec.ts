import { expect, test } from "@playwright/test";
import { CONFIG, DEPLOYMENT, EN, GUEST_AMOUNT, LISTING, MS, RPC, cast, expectNoOverflow, setLang, shot, units, watchErrors } from "./helpers";

/**
 * The demo guest wallet runs low (ADR 0052): the throwaway chain moves the guest's tokens away until it holds one base
 * unit less than a guest hold, then "Use demo guest" must show the named `demo_guest_low` sentence in the page's
 * language, never the token's revert. The tokens go back afterwards so the other specs still have a funded guest.
 */
const GUEST: string = CONFIG.accounts.demoGuest.local;
// An address nobody has a key for; anvil lets the test act as it to send the tokens back.
const SINK = "0x00000000000000000000000000000000000ca6a7";

const balance = (who: string) => BigInt(cast("call", "--rpc-url", RPC, DEPLOYMENT.tusd8, "balanceOf(address)(uint256)", who).split(" ")[0]!);
function move(from: string, to: string, value: bigint): void {
  if (value <= 0n) return;
  cast("rpc", "--rpc-url", RPC, "anvil_setBalance", from, "0x8ac7230489e80000");
  cast("rpc", "--rpc-url", RPC, "anvil_impersonateAccount", from);
  cast("send", "--rpc-url", RPC, "--unlocked", "--from", from, DEPLOYMENT.tusd8, "transfer(address,uint256)", to, value.toString());
}

test("a demo guest wallet below one hold gets a named sentence, in English and Malay", async ({ page, baseURL }, info) => {
  const keep = balance(GUEST) - (units(GUEST_AMOUNT) - 1n);
  move(GUEST, SINK, keep);
  try {
    expect(balance(GUEST)).toBe(units(GUEST_AMOUNT) - 1n);
    for (const [lang, d] of [["en", EN], ["ms", MS]] as const) {
      const noErrors = watchErrors(page);
      await setLang(page, lang, baseURL!);
      await page.goto(`/stay/${LISTING}`);
      await page.getByTestId("use-demo").click();
      const error = page.getByTestId("hold-error");
      await expect(error).toHaveText(d.errors.code.demo_guest_low);
      await expect(error).not.toContainText("contract error");
      await expectNoOverflow(page, `/stay guest low ${lang}`);
      await shot(page, info, `stay-${lang}-guest-low`);
      noErrors();
    }
  } finally {
    move(SINK, GUEST, balance(SINK));
  }
});
