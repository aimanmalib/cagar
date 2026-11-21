"""Guest path end to end on a local fork (W2): /stay/<listing> with "Use demo guest" -> Signed, Submitted, Confirmed ->
/r/<holdId>; then two captures by the merchant's capture key (one with lines from the price list, one without) and the
receipt's in-browser hash check for each. Also: layout checks (no horizontal overflow) on Chromium 1440, WebKit
iPhone 13 and 320 px, in English and Malay, with a screenshot of each page.

Needs: a fork with the Cagar deployment (`make fork`, `make deploy-fork`, demo guest funded with `make deal`), and the
app on BASE_URL (`next start` with CAGAR_NETWORK=fork CAGAR_WORKER=on). Python Playwright; run from the repo root:

    BASE_URL=http://127.0.0.1:3125 python3 e2e/guest_path.py

The full Playwright suite on both engines comes with W4; this script is the W2 check.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ.get("BASE_URL", "http://127.0.0.1:3125").rstrip("/")
RPC = os.environ.get("FORK_RPC", "http://127.0.0.1:8555")
OUT = Path(os.environ.get("AUTOPILOT_BUKTI_DIR") or os.environ.get("SHOTS_DIR") or ROOT / "state" / "shots")
CONFIG = json.loads((ROOT / "config" / "cagar.json").read_text())
DEPLOYMENT = json.loads((ROOT / "state" / "deployments" / f"{CONFIG['networks']['fork']['chainId']}.json").read_text())
LISTING = CONFIG["web"]["judgeListing"]
MERCHANT = next(m for m in CONFIG["merchants"] if m["id"] == LISTING)
DECIMALS = CONFIG["token"]["decimals"]
results: list[str] = []


def units(amount: str) -> int:
    whole, _, frac = amount.partition(".")
    return int(whole) * 10**DECIMALS + int((frac + "0" * DECIMALS)[:DECIMALS] or 0)


def cast(*args: str) -> str:
    return subprocess.run(["cast", *args], check=True, capture_output=True, text=True).stdout.strip()


def items_hash(lines: list[tuple[str, int]]) -> str:
    """keccak256(abi.encode((string label, uint256 amount)[])), as packages/cagar-sdk itemsHash."""
    tuples = ",".join(f'("{label}",{amount})' for label, amount in lines)
    return cast("keccak", cast("abi-encode", "f((string,uint256)[])", f"[{tuples}]"))


def capture(hold_id: str, lines: list[tuple[str, int]]) -> None:
    total = sum(a for _, a in lines)
    cast("send", "--rpc-url", RPC, "--unlocked", "--from", MERCHANT["local"]["captureSigner"], DEPLOYMENT["holdVault"],
         "capture(bytes32,uint128,bytes32)", hold_id, str(total), items_hash(lines))


def check(name: str, ok: bool) -> None:
    results.append(f"{'ok  ' if ok else 'FAIL'} {name}")
    if not ok:
        print("\n".join(results))
        sys.exit(1)


def no_overflow(page: Page, label: str) -> None:
    sw, cw = page.evaluate("[document.documentElement.scrollWidth, document.documentElement.clientWidth]")
    check(f"{label}: scrollWidth {sw} <= clientWidth {cw}", sw <= cw)


def shot(page: Page, name: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(OUT / f"w2-{name}.png"), full_page=True)


def guest_flow(page: Page) -> str:
    page.goto(f"{BASE}/stay/{LISTING}", wait_until="load")
    expect(page.get_by_test_id("merchant-badge")).to_contain_text("Verified on chain", timeout=45_000)
    amount = CONFIG["guestHold"]["amount"]
    expect(page.get_by_test_id("terms-max")).to_contain_text(f"You can be charged at most {amount} {CONFIG['token']['symbol']}")
    check("checkout shows the verified merchant and the at-most sentence", True)
    no_overflow(page, "chromium 1440 /stay before")
    shot(page, "stay-1440-en-before")
    page.get_by_test_id("use-demo").click()
    expect(page.get_by_test_id("tl-2")).to_have_attribute("data-state", "done", timeout=60_000)
    expect(page.get_by_test_id("tl-0")).to_have_attribute("data-state", "done")
    expect(page.get_by_test_id("tl-1")).to_have_attribute("data-state", "done")
    expect(page.get_by_test_id("tx-hash")).to_be_visible()
    expect(page.get_by_test_id("hold-done")).to_contain_text(amount)
    check("timeline reached Signed, Submitted, Confirmed with the transaction hash", True)
    no_overflow(page, "chromium 1440 /stay confirmed")
    shot(page, "stay-1440-en-confirmed")
    page.get_by_role("link", name="Open the receipt").click()
    page.wait_for_url(re.compile(r"/r/0x[0-9a-f]{64}$"))
    hold_id = page.url.rsplit("/", 1)[1]
    expect(page.get_by_test_id("receipt-status")).to_have_text("Open", timeout=45_000)
    expect(page.get_by_test_id("receipt-held")).to_have_text(amount)
    expect(page.get_by_test_id("ev-HoldAuthorized")).to_be_visible(timeout=30_000)
    check("receipt shows the open hold and its indexed authorization", True)
    return hold_id


def receipt_lines(page: Page, hold_id: str) -> None:
    listed = [(it["label"]["en"], units(it["amount"])) for it in CONFIG["captureItems"][:2]]
    capture(hold_id, listed)
    capture(hold_id, [("Not on the price list", units(CONFIG["captureItems"][-1]["amount"]))])
    page.goto(f"{BASE}/r/{hold_id}", wait_until="load")
    checks = page.get_by_test_id("lines-check")
    expect(checks).to_have_count(2, timeout=30_000)
    expect(checks.nth(0)).to_have_attribute("data-verified", "yes")
    expect(checks.nth(1)).to_have_attribute("data-verified", "no")
    for label, _ in listed:
        expect(page.get_by_text(label, exact=True)).to_be_visible()
    check("receipt proves listed capture lines in the browser and refuses unlisted ones", True)
    no_overflow(page, "chromium 1440 /r")
    shot(page, "receipt-1440-en")


def layouts(browser_name: str, browser, device: dict, hold_id: str, tag: str) -> None:
    for lang in ("en", "ms"):
        ctx = browser.new_context(**device)
        ctx.add_cookies([{"name": "cagar-lang", "value": lang, "url": BASE}])
        page = ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for path, name in ((f"/stay/{LISTING}", "stay"), (f"/r/{hold_id}", "receipt"), ("/r/0x12", "badid")):
            page.goto(f"{BASE}{path}", wait_until="load")
            if name == "stay":
                expect(page.get_by_test_id("merchant-badge")).to_contain_text("Disahkan" if lang == "ms" else "Verified", timeout=45_000)
            if name == "receipt":
                expect(page.get_by_test_id("lines-check").first).to_be_visible(timeout=45_000)
                expect(page.get_by_test_id("receipt-status")).to_have_text("Terbuka" if lang == "ms" else "Open")
            page.wait_for_timeout(800)
            no_overflow(page, f"{browser_name} {tag} {lang} {path}")
            shot(page, f"{name}-{tag}-{lang}")
        check(f"{browser_name} {tag} {lang}: no page errors {errors}", not errors)
        ctx.close()


def main() -> None:
    with sync_playwright() as p:
        chromium = p.chromium.launch()
        ctx = chromium.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        hold_id = guest_flow(page)
        receipt_lines(page, hold_id)
        ctx.close()
        layouts("chromium", chromium, {"viewport": {"width": 320, "height": 720}}, hold_id, "320")
        chromium.close()
        webkit = p.webkit.launch()
        layouts("webkit", webkit, p.devices["iPhone 13"], hold_id, "iphone13")
        webkit.close()
    print("\n".join(results))
    print(f"hold {hold_id}")


if __name__ == "__main__":
    main()
