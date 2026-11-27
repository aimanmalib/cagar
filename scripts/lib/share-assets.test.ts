import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The files Next serves for link previews and the browser tab (made by brand/jana-aset.py). Limits match what
// preview crawlers accept: WhatsApp shows no preview for an og:image over 300 KB, and an icon of a few bytes is blank.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const APP = join(ROOT, "web/src/app");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(buf: Buffer) {
  expect(buf.subarray(0, 8).equals(PNG)).toBe(true);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe("share and icon files", () => {
  it("has a 1200 x 630 share card under 300 KB", () => {
    const card = readFileSync(join(APP, "opengraph-image.png"));
    expect(pngSize(card)).toEqual({ width: 1200, height: 630 });
    expect(card.length).toBeLessThanOrEqual(300 * 1024);
  });

  it("has a favicon.ico whose frames are PNG images", () => {
    const ico = readFileSync(join(APP, "favicon.ico"));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const size = ico.readUInt32LE(6 + 16 * i + 8);
      const offset = ico.readUInt32LE(6 + 16 * i + 12);
      const frame = ico.subarray(offset, offset + size);
      expect(frame.length).toBe(size);
      expect(pngSize(frame).width).toBe(ico[6 + 16 * i] || 256);
    }
  });

  it("has a 512 px app icon", () => {
    expect(pngSize(readFileSync(join(APP, "icon.png")))).toEqual({ width: 512, height: 512 });
  });

  it("makes the share card from the repository's own tokens, fonts and captures, with nothing fetched from the network", () => {
    const script = readFileSync(join(ROOT, "brand/jana-aset.py"), "utf8");
    expect(script).not.toMatch(/https?:\/\//);
    for (const used of ["token.css", "figtree-latin.woff2", "browser-light.webp", "phone-light.webp"]) expect(script).toContain(used);
  });

  it("builds every page's metadata from siteMetadata, so og:title and twitter:card are never dropped", () => {
    expect(readFileSync(join(APP, "layout.tsx"), "utf8")).toMatch(/return siteMetadata\(/);
  });
});
