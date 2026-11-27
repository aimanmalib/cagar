#!/usr/bin/env python3
"""device-shots.py: the two product pictures in the home page's device frames, captured from a running Cagar site.

    python3 tools/device-shots.py --base https://cagar.sasateguh.com

Opens the guest checkout of web.judgeListing on an iPhone 13 (WebKit) and, on a 1440 x 900 desktop (Chromium), the
receipt of the newest hold the site's indexer saw captured (GET /api/activity), so the browser frame shows a real
itemized charge rather than an empty board. Each in the light and the dark theme (prefers-color-scheme; no theme
cookie is set), in English; writes
web/src/components/home/shots/{phone,browser}-{light,dark}.webp. The pages are only read: nothing is signed or sent.
Next imports the files statically, so their URLs carry a content hash. Re-run after the screens change; the script
stops if a page logs an error or a picture grows past MAX_BYTES (ADR 0039)."""
import argparse
import io
import json
import os
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "web", "src", "components", "home", "shots")
MAX_BYTES = 60 * 1024
QUALITY = 80
SETTLE_MS = 1500  # after network idle: the live counts and the board's first poll draw

# frame -> (browser, viewport, device scale, path, width of the saved picture)
SHOTS = {
    "phone": ("webkit", {"width": 390, "height": 844}, 2, "/stay/{listing}", 600),
    "browser": ("chromium", {"width": 1440, "height": 900}, 1, "/r/{hold}", 1440),
}


def newest_capture(p, base):
    """The hold id of the newest Captured event in the site's activity feed (a browser request: the CDN refuses bare clients)."""
    api = p.request.new_context()
    events = api.get(base + "/api/activity", timeout=20000).json()["events"]
    api.dispose()
    captured = [e for e in events if e["kind"] == "Captured" and e.get("holdId")]
    if not captured:
        sys.exit("the indexer has no captured hold to show")
    return max(captured, key=lambda e: (e["blockNumber"], e["logIndex"]))["holdId"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    base = ap.parse_args().base.rstrip("/")
    with open(os.path.join(ROOT, "config", "cagar.json")) as f:
        listing = json.load(f)["web"]["judgeListing"]
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        hold = newest_capture(p, base)
        for frame, (engine, viewport, scale, path, width) in SHOTS.items():
            browser = getattr(p, engine).launch()
            for theme in ("light", "dark"):
                ctx = browser.new_context(
                    viewport=viewport, device_scale_factor=scale, locale="en-GB", color_scheme=theme,
                    is_mobile=frame == "phone", has_touch=frame == "phone",
                )
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(base + path.format(listing=listing, hold=hold), wait_until="networkidle")
                page.wait_for_timeout(SETTLE_MS)
                if errors:
                    sys.exit(f"{frame} {theme}: page error {errors[0]}")
                png = page.screenshot()
                ctx.close()
                img = Image.open(io.BytesIO(png)).convert("RGB")
                img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
                out = os.path.join(OUT, f"{frame}-{theme}.webp")
                img.save(out, "WEBP", quality=QUALITY, method=6)
                size = os.path.getsize(out)
                if size > MAX_BYTES:
                    sys.exit(f"{frame} {theme}: {size} bytes is over {MAX_BYTES}")
                print(f"{os.path.relpath(out, ROOT)} {img.width}x{img.height} {size} B")
            browser.close()


if __name__ == "__main__":
    main()
