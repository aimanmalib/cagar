"""Host path end to end on a local fork (W3): a demo guest hold appears on /host; the host charges two price-list
lines (Charge -> confirmed), the indexer shows what is left, Release returns the rest; the receipt proves the lines
in the browser and /activity lists the events. Also: refusals through the API (unknown line, a closed hold by its
contract error name) and layout checks (no horizontal overflow, no page errors) for /host and /activity on
Chromium 1440, Chromium 320 and WebKit iPhone 13, in English and Malay, with a screenshot of each page.

Needs the same setup as e2e/guest_path.py (fork, `make deploy-fork`, demo guest funded, `next start` with
CAGAR_WORKER=on). Python Playwright; run from the repo root:

    BASE_URL=http://127.0.0.1:3125 python3 e2e/host_path.py
"""

import json
import re
import time
import urllib.error
import urllib.request

from playwright.sync_api import Page, expect, sync_playwright

from guest_path import BASE, CONFIG, DEPLOYMENT, OUT, RPC, cast, check, no_overflow, results, units

LISTING = CONFIG["web"]["judgeListing"]
ITEMS = CONFIG["captureItems"][:2]
DECIMALS = CONFIG["token"]["decimals"]


def api(method: str, path: str, body: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"{BASE}{path}", data=data, method=method, headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def amount(base_units: int) -> str:
    whole, frac = divmod(base_units, 10**DECIMALS)
    text = str(frac).rjust(DECIMALS, "0").rstrip("0").ljust(2, "0")
    return f"{whole}.{text}"


def demo_hold() -> str:
    status, body = api("POST", "/api/relay/demo-authorize", {"merchantId": LISTING})
    check(f"demo hold placed through the relayer ({status})", status == 200 and body.get("ok") is True)
    hold_id = body["holdId"]
    deadline = time.time() + 90
    while time.time() < deadline:
        _, listed = api("GET", f"/api/host/{LISTING}/holds")
        if any(h["holdId"] == hold_id for h in listed.get("holds", [])):
            check("the indexed hold is listed by GET /api/host/<merchant>/holds", True)
            return hold_id
        time.sleep(2)
    check("the hold reached the host list within 90 s", False)
    return hold_id


def shot(page: Page, name: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(OUT / f"w3-{name}.png"), full_page=True)


def host_flow(page: Page, hold_id: str) -> None:
    page.goto(f"{BASE}/host?m={LISTING}", wait_until="load")
    card = page.locator(f'[data-testid="host-hold"][data-hold="{hold_id}"]')
    expect(card).to_be_visible(timeout=45_000)
    held = units(CONFIG["guestHold"]["amount"])
    expect(card.get_by_test_id("hold-left")).to_have_text(amount(held))
    expect(card.get_by_test_id("capture")).to_be_disabled()
    check("an empty charge cannot be sent", True)
    for it in ITEMS:
        card.get_by_test_id(f"pick-{it['id']}").check()
    charged = sum(units(it["amount"]) for it in ITEMS)
    expect(card.get_by_test_id("capture")).to_contain_text(amount(charged))
    no_overflow(page, "chromium 1440 /host picked")
    shot(page, "host-1440-en-picked")
    card.get_by_test_id("capture").click()
    notice = page.get_by_test_id("host-notice")
    expect(notice).to_have_attribute("data-step", "confirmed", timeout=60_000)
    check("Charge reached confirmed with its transaction", True)
    expect(card.get_by_test_id("hold-left")).to_have_text(amount(held - charged), timeout=45_000)
    check(f"the indexer shows {amount(held - charged)} left after the charge", True)
    shot(page, "host-1440-en-charged")
    card.get_by_test_id("release").click()
    expect(notice).to_have_attribute("data-step", "confirmed", timeout=60_000)
    expect(card).to_have_count(0, timeout=45_000)
    check("Release confirmed and the closed hold left the board", True)

    state = cast("call", "--rpc-url", RPC, DEPLOYMENT["holdVault"],
                 "holdOf(bytes32)((address,uint64,address,uint8,uint128,uint128,uint128,bytes32))", hold_id)
    fields = [f.strip() for f in re.sub(r"\s*\[[^\]]*\]", "", state).strip("()").split(",")]
    check(f"on chain: closed, captured {charged}, released {held - charged} ({fields[3:7]})", fields[3:7] == ["2", str(held), str(charged), str(held - charged)])

    page.goto(f"{BASE}/r/{hold_id}", wait_until="load")
    lines = page.get_by_test_id("lines-check")
    expect(lines).to_have_count(1, timeout=45_000)
    expect(lines.first).to_have_attribute("data-verified", "yes")
    expect(page.get_by_test_id("ev-Released")).to_be_visible(timeout=45_000)
    check("the receipt proves the host's lines in the browser and shows the release", True)

    page.goto(f"{BASE}/activity", wait_until="load")
    expect(page.get_by_test_id("act-Captured").first).to_be_visible(timeout=30_000)
    expect(page.get_by_test_id("act-HoldAuthorized").first).to_contain_text(next(m["displayName"] for m in CONFIG["merchants"] if m["id"] == LISTING))
    check("/activity lists the charge and names the merchant of the hold", True)

    status, body = api("POST", f"/api/host/{LISTING}/capture", {"holdId": hold_id, "items": [ITEMS[0]["id"]]})
    check(f"capture on the closed hold is refused by name ({status} {body.get('revert')})", status == 422 and body.get("revert") == "HoldClosed")
    status, body = api("POST", f"/api/host/{LISTING}/capture", {"holdId": hold_id, "items": ["not-on-the-list"]})
    check(f"a line off the price list is refused before any transaction ({status})", status == 400)


def layouts(browser_name: str, browser, device: dict, tag: str) -> None:
    for lang in ("en", "ms"):
        ctx = browser.new_context(**device)
        ctx.add_cookies([{"name": "cagar-lang", "value": lang, "url": BASE}])
        page = ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        for path, name in ((f"/host?m={LISTING}", "host"), ("/activity", "activity")):
            page.goto(f"{BASE}{path}", wait_until="load")
            ready = "host-hold" if name == "host" else "activity-feed"
            expect(page.get_by_test_id(ready).first).to_be_visible(timeout=45_000)
            if name == "host":
                page.get_by_test_id(f"pick-{ITEMS[0]['id']}").first.check()
            page.evaluate("window.scrollBy(0, 600)")
            page.wait_for_timeout(600)
            no_overflow(page, f"{browser_name} {tag} {lang} {path}")
            shot(page, f"{name}-{tag}-{lang}")
        check(f"{browser_name} {tag} {lang}: no page errors {errors}", not errors)
        ctx.close()


def main() -> None:
    with sync_playwright() as p:
        chromium = p.chromium.launch()
        ctx = chromium.new_context(viewport={"width": 1440, "height": 900})
        host_flow(ctx.new_page(), demo_hold())
        ctx.close()
        open_hold = demo_hold()  # an open hold so the layout pages show a card with its form
        layouts("chromium", chromium, {"viewport": {"width": 1440, "height": 900}}, "1440")
        layouts("chromium", chromium, {"viewport": {"width": 320, "height": 720}}, "320")
        chromium.close()
        webkit = p.webkit.launch()
        layouts("webkit", webkit, p.devices["iPhone 13"], "iphone13")
        webkit.close()
    print("\n".join(results))
    print(f"open hold left for the keeper: {open_hold}")


if __name__ == "__main__":
    main()
