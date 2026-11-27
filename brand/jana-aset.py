#!/usr/bin/env python3
"""jana-aset.py: every image made from the brand mark, rendered with Chromium through Playwright.

    uv run --with playwright==1.58.0 --with pillow python3 brand/jana-aset.py

Writes
  brand/logo-512.png, brand/logo-64.png   README header (PNG because not every README renderer trusts SVG gradients)
  web/src/app/favicon.ico                 32 and 64 px PNG frames; Next serves it at /favicon.ico
  web/src/app/icon.png                    512 px; Next links it as <link rel="icon">
  web/src/app/opengraph-image.png         1200 x 630 share card (og:image, also used by twitter:card)

The share card is the home page's first screen in small (ADR 0040): the mark and the headline on the left, the real
receipt in a browser frame and the real check-in in a phone frame on the right. It takes its colors and sizes from
web/src/app/token.css, its fonts from web/src/app/fonts, its pictures from web/src/components/home/shots and its words
from locales/en.json, so nothing is typed twice and nothing is fetched from the network. Share cards over 300 KB get
no preview in WhatsApp: a bigger card is reduced to a palette, and the script stops if it is still too big."""
import base64
import io
import json
import os
import struct
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
APP = os.path.join(ROOT, "web", "src", "app")
SHOTS = os.path.join(ROOT, "web", "src", "components", "home", "shots")
OG_MAX_BYTES = 300 * 1024
OG_SIZE = {"width": 1200, "height": 630}

svg = open(os.path.join(HERE, "logo.svg")).read()


def sized(size):
    return svg.replace('width="256" height="256"', f'width="{size}" height="{size}"', 1)


def data_url(path, kind):
    return f"data:{kind};base64," + base64.b64encode(open(path, "rb").read()).decode()


def words():
    en = json.load(open(os.path.join(ROOT, "locales", "en.json")))
    home = en["home"]
    return {"title": home["title"], "tagline": home["tagline"], "bar": home["hero"]["browserBar"]}


def ico(frames):
    """ICO container with PNG frames (Vista+ and every browser read PNG inside ICO)."""
    head = struct.pack("<HHH", 0, 1, len(frames))
    offset = 6 + 16 * len(frames)
    entries, blobs = b"", b""
    for size, png in frames:
        entries += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(png), offset + len(blobs))
        blobs += png
    return head + entries + blobs


def card_html(w):
    token = open(os.path.join(APP, "token.css")).read()
    sans = data_url(os.path.join(APP, "fonts", "figtree-latin.woff2"), "font/woff2")
    browser = data_url(os.path.join(SHOTS, "browser-light.webp"), "image/webp")
    phone = data_url(os.path.join(SHOTS, "phone-light.webp"), "image/webp")
    return f"""<!doctype html><html data-tema="terang"><head><meta charset="utf-8"><style>
{token}
@font-face {{ font-family: Figtree; src: url({sans}) format("woff2"); font-weight: 300 900; }}
* {{ box-sizing: border-box; margin: 0; }}
:root {{ --u: var(--jarak-unit); }}
body {{ width: 1200px; height: 630px; overflow: hidden; background: var(--latar); color: var(--teks); font-family: var(--fon-paparan); }}
.card {{ position: relative; height: 100%; display: grid; grid-template-columns: 520px 1fr; }}
.words {{ display: flex; flex-direction: column; justify-content: space-between; padding: calc(var(--u) * 8) 0 calc(var(--u) * 7) calc(var(--u) * 8); }}
.brand {{ display: flex; align-items: center; gap: calc(var(--u) * 2); font-size: 40px; font-weight: 800; letter-spacing: -.02em; }}
h1 {{ font-size: 54px; line-height: 1.02; font-weight: 800; letter-spacing: -.035em; text-wrap: balance; }}
p {{ font-size: 24px; font-weight: 500; color: var(--teks-redup); text-wrap: balance; }}
.stage {{ position: relative; }}
.stage::before {{ content: ""; position: absolute; inset: 64px -40px 40px 40px; border-radius: calc(var(--jejari) * 2); background: var(--aksen-lembut); }}
.browser {{ position: absolute; top: 104px; left: 112px; width: 760px; border-radius: var(--jejari) 0 0 var(--jejari); overflow: hidden;
  background: var(--kertas); box-shadow: 0 32px 64px -32px var(--bayang), 0 0 0 1px var(--sempadan); }}
.bar {{ display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; background: var(--bar-pelayar); color: var(--teks-redup);
  font-size: 14px; font-weight: 500; }}
.bar i {{ width: 9px; height: 9px; border-radius: 50%; background: color-mix(in oklab, var(--bingkai) 25%, var(--bar-pelayar)); }}
.bar span {{ margin-left: 8px; }}
.browser img {{ display: block; width: 100%; }}
.phone {{ position: absolute; left: 0; top: 214px; width: 200px; padding: 8px; border-radius: 34px; background: var(--bingkai);
  box-shadow: 0 24px 48px -16px var(--bayang); }}
.phone img {{ display: block; width: 100%; border-radius: 27px; }}
</style></head><body><div class="card">
  <div class="words">
    <div class="brand">{sized(64)}<span>Cagar</span></div>
    <h1>{w['title']}</h1>
    <p>{w['tagline']}</p>
  </div>
  <div class="stage">
    <div class="browser"><div class="bar"><i></i><i></i><i></i><span>{w['bar']}</span></div><img src="{browser}" alt=""></div>
    <div class="phone"><img src="{phone}" alt=""></div>
  </div>
</div></body></html>"""


def shrink(png):
    """Over OG_MAX_BYTES: quantize to a palette (fewest colors last) and keep the smallest that fits."""
    if len(png) <= OG_MAX_BYTES:
        return png
    from PIL import Image
    img = Image.open(io.BytesIO(png)).convert("RGB")
    for colors in (256, 128):
        buf = io.BytesIO()
        img.quantize(colors=colors, method=Image.Quantize.MEDIANCUT).save(buf, "PNG", optimize=True)
        if buf.tell() <= OG_MAX_BYTES:
            return buf.getvalue()
    raise SystemExit(f"share card is over {OG_MAX_BYTES} bytes even as a palette image")


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        shots = {}
        for size in (512, 64, 32):
            pg = b.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
            pg.set_content(f'<html><body style="margin:0;background:transparent">{sized(size)}</body></html>')
            shots[size] = pg.screenshot(omit_background=True)
        pg = b.new_page(viewport=OG_SIZE, device_scale_factor=1, color_scheme="light")
        pg.set_content(card_html(words()), wait_until="load")
        pg.evaluate("Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())])")
        card = shrink(pg.screenshot(clip={"x": 0, "y": 0, **OG_SIZE}))
        b.close()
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
