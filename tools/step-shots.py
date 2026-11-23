#!/usr/bin/env python3
"""step-shots.py: the three pictures on the home page's judge steps, cut from the README screenshots.

    python3 tools/step-shots.py

Reads docs/images/{checkout,receipt,agent-blocked}.png (1440 px wide captures of the real screens, made by
tools/readme-shots.mjs) and writes web/src/components/home/shots/{guest,host,agent}.webp: one 4:3 crop of the part
of each screen that the step leads to, at about the size of the crop in its source. Next imports them statically, so their
URLs carry a content hash and a new crop is never served from a stale cache. Re-run after the README screenshots
are taken again; the script stops if a crop falls outside its source or a picture grows past MAX_BYTES."""
import os
import sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "docs", "images")
OUT = os.path.join(ROOT, "web", "src", "components", "home", "shots")
WIDTH = 640  # about the crop width in the 1x source (no point upscaling further); the card shows it at most 300 px
RATIO = 3 / 4  # height / width, the same aspect-ratio as .step-shot
MAX_BYTES = 60 * 1024
QUALITY = 82

# step id -> (source file, left, top, crop width) in source pixels; the height follows from RATIO.
CROPS = {
    "guest": ("checkout.png", 712, 298, 580),  # "Deposit held" and the start of the progress list
    "host": ("receipt.png", 744, 290, 540),  # the receipt history: authorized, captured with the itemsHash check
    "agent": ("agent-blocked.png", 682, 836, 600),  # the agent's calls ending in "Refused" by the contract
}


def main():
    os.makedirs(OUT, exist_ok=True)
    for step, (name, left, top, width) in CROPS.items():
        img = Image.open(os.path.join(SRC, name)).convert("RGB")
        box = (left, top, left + width, top + round(width * RATIO))
        if box[2] > img.width or box[3] > img.height:
            sys.exit(f"{step}: crop {box} falls outside {name} ({img.width} x {img.height})")
        shot = img.crop(box).resize((WIDTH, round(WIDTH * RATIO)), Image.LANCZOS)
        path = os.path.join(OUT, f"{step}.webp")
        shot.save(path, "WEBP", quality=QUALITY, method=6)
        size = os.path.getsize(path)
        if size > MAX_BYTES:
            sys.exit(f"{step}: {size} bytes is over {MAX_BYTES}")
        print(f"{os.path.relpath(path, ROOT)} {shot.width}x{shot.height} {size} B")


if __name__ == "__main__":
    main()
