#!/usr/bin/env python3
"""jana-aset.py: every image made from the brand mark, rendered with Chromium through Playwright.

    uv run --with playwright==1.58.0 python3 brand/jana-aset.py

Writes
  brand/logo-512.png, brand/logo-64.png   README header (PNG because not every README renderer trusts SVG gradients)
  web/src/app/favicon.ico                 32 and 64 px PNG frames; Next serves it at /favicon.ico
  web/src/app/icon.png                    512 px; Next links it as <link rel="icon">
  web/src/app/opengraph-image.png         1200 x 630 share card (og:image, also used by twitter:card)

The mark is the one in web/src/components/Mark.tsx, drawn on a dark tile with the returning corner in amber.
The share card takes its colors from web/src/app/globals.css and its words from locales/en.json, so neither is
typed twice. Share cards over 300 KB get no preview in WhatsApp; the script stops if the card is bigger."""
import json
import os
import re
import struct
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
APP = os.path.join(ROOT, "web", "src", "app")
OG_MAX_BYTES = 300 * 1024
TOKENS = ("paper", "card", "ink", "ink-2", "held", "charged-fill", "returned-fill")

svg = open(os.path.join(HERE, "logo.svg")).read()


def sized(size):
    return svg.replace('width="256" height="256"', f'width="{size}" height="{size}"', 1)


def tokens():
    css = open(os.path.join(APP, "globals.css")).read()
    out = {}
    for name in TOKENS:
        m = re.search(r"--%s:\s*(#[0-9a-fA-F]{3,8});" % re.escape(name), css)
        if not m:
            raise SystemExit(f"globals.css has no --{name} color")
        out[name] = m.group(1)
    return out


def words():
    en = json.load(open(os.path.join(ROOT, "locales", "en.json")))
    slip = en["home"]["slip"]
    return {"title": en["home"]["title"], "held": slip["held"], "charged": slip["charged"], "returns": slip["returns"]}


def ico(frames):
    """ICO container with PNG frames (Vista+ and every browser read PNG inside ICO)."""
    head = struct.pack("<HHH", 0, 1, len(frames))
    offset = 6 + 16 * len(frames)
    entries, blobs = b"", b""
    for size, png in frames:
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(png), offset + len(blobs))
        blobs += png
    return head + entries + blobs


def card_html(t, w):
    return f"""<html><head>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@500;800&display=block" rel="stylesheet">
<style>
  body {{ margin:0; width:1200px; height:630px; background:{t['paper']}; color:{t['ink']};
         font-family:'Schibsted Grotesk', system-ui, sans-serif; display:flex; flex-direction:column;
         justify-content:space-between; padding:72px 80px; box-sizing:border-box; }}
  .top {{ display:flex; align-items:center; gap:28px; }}
  .name {{ font-size:64px; font-weight:800; letter-spacing:-.02em; }}
  h1 {{ font-size:58px; line-height:1.08; font-weight:800; letter-spacing:-.025em; margin:0; max-width:1000px; }}
  .bar {{ display:flex; height:28px; border-radius:14px; overflow:hidden; border:4px solid {t['held']}; background:{t['card']}; }}
  .bar span {{ display:block; height:100%; }}
  .legend {{ display:flex; gap:40px; margin-top:18px; font-size:26px; font-weight:500; color:{t['ink-2']}; }}
  .legend i {{ display:inline-block; width:18px; height:18px; border-radius:5px; margin-right:12px; vertical-align:-2px; }}
</style></head><body>
  <div class="top">{sized(112)}<span class="name">Cagar</span></div>
  <h1>{w['title']}</h1>
  <div>
    <div class="bar"><span style="width:35%;background:{t['charged-fill']}"></span><span style="width:65%;background:{t['returned-fill']}"></span></div>
    <div class="legend"><span><i style="box-sizing:border-box;border:4px solid {t['held']}"></i>{w['held']}</span><span><i style="background:{t['charged-fill']}"></i>{w['charged']}</span><span><i style="background:{t['returned-fill']}"></i>{w['returns']}</span></div>
  </div>
</body></html>"""


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        shots = {}
        for size in (512, 64, 32):
            pg = b.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
            pg.set_content(f'<html><body style="margin:0;background:transparent">{sized(size)}</body></html>')
            shots[size] = pg.screenshot(omit_background=True)
        pg = b.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
        pg.set_content(card_html(tokens(), words()), wait_until="networkidle")
        pg.evaluate("document.fonts.ready")
        card = pg.screenshot()
        b.close()
    if len(card) > OG_MAX_BYTES:
        raise SystemExit(f"share card is {len(card)} bytes, over {OG_MAX_BYTES}")
    files = {
        os.path.join(HERE, "logo-512.png"): shots[512],
        os.path.join(HERE, "logo-64.png"): shots[64],
        os.path.join(APP, "icon.png"): shots[512],
        os.path.join(APP, "favicon.ico"): ico([(32, shots[32]), (64, shots[64])]),
        os.path.join(APP, "opengraph-image.png"): card,
    }
    for path, data in files.items():
        with open(path, "wb") as f:
            f.write(data)
        print(f"{os.path.relpath(path, ROOT)} {len(data)} bytes")


if __name__ == "__main__":
    main()
