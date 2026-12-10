import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import cagar from "../../../config/cagar.json";
import en from "../../../locales/en.json";
import ms from "../../../locales/ms.json";
import { holdBarLabel, holdFigures } from "./hold-slip";
import { autoplaySrc } from "./video";

/**
 * The hero's product strip and the demo video poster (ADR 0056). The strip and the problem section's slip draw from one
 * function, so the hero can never show other numbers than the slip; the poster is a file the site serves, and the
 * player only loads once the poster is pressed.
 */
const ROOT = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const base = {
  token: { symbol: "tUSD8", decimals: 6 },
  guestHold: { amount: "1.00" },
  web: { judgeListing: "a" },
  merchants: [{ id: "a", displayName: "Stay A", demo: true, inDemoMandate: true }],
  captureItems: [
    { id: "x", amount: "0.15", label: { en: "X", ms: "X" } },
    { id: "y", amount: "0.20", label: { en: "Y", ms: "Y" } },
    { id: "z", amount: "0.90", label: { en: "Z", ms: "Z" } },
  ],
} as unknown as Parameters<typeof holdFigures>[0];

describe("hold figures", () => {
  it("charges the items that fit in the hold and returns the rest", () => {
    const f = holdFigures(base);
    expect(f.items.map((i) => i.id)).toEqual(["x", "y"]);
    expect([f.merchant, f.held, f.charged, f.back, f.chargedShare]).toEqual(["Stay A", "1.00", "0.35", "0.65", 0.35]);
  });

  it("follows guestHold.amount from config rather than a number of its own", () => {
    const f = holdFigures({ ...base, guestHold: { ...base.guestHold, amount: "0.50" } });
    expect([f.held, f.charged, f.back, f.chargedShare]).toEqual(["0.50", "0.35", "0.15", 0.7]);
  });

  it("is what both the hero strip and the problem slip draw", () => {
    for (const file of ["web/src/components/home/HoldSlip.tsx"]) {
      const src = read(file);
      expect(src.match(/holdFigures\(config\)/g)?.length, file).toBe(2);
      expect(src).not.toMatch(/addAmounts|subAmounts/);
    }
    expect(read("web/src/components/home/Hero.tsx")).toMatch(/<HoldStrip \/>/);
  });

  it("names both bars with every figure, so a segment that hides its text loses nothing for a screen reader", () => {
    const f = holdFigures({ ...base, guestHold: { ...base.guestHold, amount: "0.50" } });
    expect(holdBarLabel(f, { charged: "Charged", returns: "Returns by itself", symbol: "tUSD8" })).toBe("Charged 0.35, Returns by itself 0.15 tUSD8");
    const src = read("web/src/components/home/HoldSlip.tsx");
    expect(src.match(/role="img"/g)?.length).toBe(2);
    expect(src.match(/aria-label=\{holdBarLabel\(/g)?.length).toBe(2);
  });

  it("hides strip text that does not fit by wrapping it out of sight, with no width written in the component", () => {
    const css = read("web/src/app/home.css");
    expect(css).toMatch(/\.strip-seg \{[^}]*flex-flow: row-reverse wrap;[^}]*overflow: hidden;/);
    expect(css).toMatch(/\.strip-seg::before \{ content: ""; width: 0;/);
    const strip = read("web/src/components/home/HoldSlip.tsx").split("export function HoldStrip")[1];
    expect(strip).not.toMatch(/\d+(px|em|rem|ch)/);
  });

  it("has the strip text in both languages", () => {
    for (const m of [en, ms]) {
      expect(m.home.strip.label).toContain("{merchant}");
      expect(m.home.strip.back).not.toBe("");
      expect(m.home.strip.label).not.toMatch(/\d/);
    }
  });
});

describe("demo video poster", () => {
  it("is a product capture the site serves, small enough for a phone", () => {
    const poster = cagar.web.videoPoster;
    expect(poster).toMatch(/^\/[\w.-]+\.webp$/);
    const file = join(ROOT, "web/public", poster);
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThan(80 * 1024);
  });

  it("loads the player only after the poster is pressed, then starts it", () => {
    const demo = read("web/src/components/home/Demo.tsx");
    expect(demo).toMatch(/videoPoster && !playing \?/);
    expect(demo).toMatch(/onClick=\{\(\) => setPlaying\(true\)\}/);
    expect(autoplaySrc("https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0")).toBe("https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0&autoplay=1");
    expect(autoplaySrc("https://example.com/v")).toBe("https://example.com/v?autoplay=1");
    for (const m of [en, ms]) expect(m.home.demo.play).not.toBe("");
  });
});
