import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The product pictures in the home page's phone and browser frames (made by tools/device-shots.py from the running
// site, ADR 0039): a light and a dark capture of each, WebP small enough for a phone, imported by the frames component
// (so their URLs are hashed), and described in both languages.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const HOME = join(ROOT, "web/src/components/home");
const FRAMES = ["phone", "browser"];
const MAX_BYTES = 60 * 1024;

describe("home device-frame pictures", () => {
  const component = readFileSync(join(HOME, "DeviceStage.tsx"), "utf8");

  for (const frame of FRAMES) {
    for (const theme of ["light", "dark"]) {
      it(`has a small ${theme} WebP for the ${frame} frame, imported by the stage`, () => {
        const file = readFileSync(join(HOME, "shots", `${frame}-${theme}.webp`));
        expect(file.subarray(0, 4).toString("latin1")).toBe("RIFF");
        expect(file.subarray(8, 12).toString("latin1")).toBe("WEBP");
        expect(file.length).toBeLessThanOrEqual(MAX_BYTES);
        expect(component).toContain(`from "./shots/${frame}-${theme}.webp"`);
      });
    }
  }

  it("describes both pictures in English and in Malay", () => {
    for (const lang of ["en", "ms"]) {
      const hero = JSON.parse(readFileSync(join(ROOT, "locales", `${lang}.json`), "utf8")).home.hero;
      for (const key of ["phoneAlt", "browserAlt"]) expect(hero[key], `${lang} ${key}`).toMatch(/\S{3,}/);
    }
  });
});
