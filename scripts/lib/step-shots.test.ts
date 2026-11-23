import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The pictures on the home page's three judge steps (made by tools/step-shots.py from the README screenshots).
// Without them the home page is text and icons only. Each must be a WebP small enough for a phone, imported by the
// steps component (so its URL is hashed), and described in both languages.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const HOME = join(ROOT, "web/src/components/home");
const STEPS = ["guest", "host", "agent"];
const MAX_BYTES = 60 * 1024;

describe("home step pictures", () => {
  const component = readFileSync(join(HOME, "JudgeSteps.tsx"), "utf8");

  for (const step of STEPS) {
    it(`has a small WebP for the ${step} step, imported by the steps component`, () => {
      const file = readFileSync(join(HOME, "shots", `${step}.webp`));
      expect(file.subarray(0, 4).toString("latin1")).toBe("RIFF");
      expect(file.subarray(8, 12).toString("latin1")).toBe("WEBP");
      expect(file.length).toBeLessThanOrEqual(MAX_BYTES);
      expect(component).toContain(`from "./shots/${step}.webp"`);
    });
  }

  it("describes every picture in English and in Malay", () => {
    for (const lang of ["en", "ms"]) {
      const steps = JSON.parse(readFileSync(join(ROOT, "locales", `${lang}.json`), "utf8")).home.steps;
      for (const step of STEPS) expect(steps[step].shot, `${lang} ${step}`).toMatch(/\S{3,}/);
    }
  });

  it("renders the pictures with their alt text", () => {
    expect(component).toMatch(/<img[\s\S]*className="step-shot"[\s\S]*alt=\{s\.shot\}/);
  });
});
