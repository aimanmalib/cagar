import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * deck/index.html is the slide deck (ADR 0021). Its numbers must come from the measured sources, its slide labels must
 * be the event's judging criteria, and it must stay within the slide limit. These checks fail when an edit breaks that.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const MAX_SLIDES = 10;
const CRITERIA = [
  "User experience and presentation",
  "Innovation and originality",
  "Technical quality and platform integration",
  "Real-world utility and market potential",
  "Safety, trust and controls",
];
const NUMBER_SOURCES = ["docs/TEST-RESULTS.md", "README.md", "config/cagar.json"];

const html = read("deck/index.html");
const slides = [...html.matchAll(/<section class="slide[^"]*"[^>]*>([\s\S]*?)<\/section>/g)].map((m) => m[1]!);

/** Visible text plus image alt text, without markup, comments or the "NN / NN" slide counter. */
function slideText(slide: string): string {
  const alts = [...slide.matchAll(/\balt="([^"]*)"/g)].map((m) => m[1]!);
  const text = slide
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\b\d{2} \/ \d{2}\b/g, " ");
  return [text, ...alts].join(" ");
}

const numbersIn = (text: string) =>
  new Set([...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,+$/, "")));

/** Page objects in a PDF written without object streams, as Chromium's print-to-PDF writes them. */
const pdfPageCount = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;

describe("slide deck", () => {
  it(`has between 2 and ${MAX_SLIDES} slides`, () => {
    expect(slides.length).toBeGreaterThanOrEqual(2);
    expect(slides.length).toBeLessThanOrEqual(MAX_SLIDES);
  });

  it("labels every slide after the cover with a judging criterion and its position, and uses all five", () => {
    const labels = slides.slice(1).map((s, k) => {
      const m = s.match(/<div class="chrome"><span>([^<]+)<\/span><span>(\d{2}) \/ (\d{2})<\/span><\/div>/);
      expect(m, `slide ${k + 2} has no chrome line`).toBeTruthy();
      expect([Number(m![2]), Number(m![3])]).toEqual([k + 2, slides.length]);
      return m![1]!;
    });
    for (const label of labels) expect(CRITERIA).toContain(label);
    expect(new Set(labels)).toEqual(new Set(CRITERIA));
  });

  it("takes every number from the test results, the README or the config", () => {
    const known = numbersIn(NUMBER_SOURCES.map(read).join("\n"));
    const missing = slides.flatMap((s, k) => [...numbersIn(slideText(s))].filter((n) => !known.has(n)).map((n) => `slide ${k + 1}: ${n}`));
    expect(missing).toEqual([]);
  });

  it("points every image at a file in deck/ and gives it alt text", () => {
    const imgs = [...html.matchAll(/<img\s[^>]*>/g)].map((m) => m[0]);
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      const src = img.match(/\bsrc="([^"]+)"/)![1]!;
      expect(existsSync(join(ROOT, "deck", src)), src).toBe(true);
      expect(img.match(/\balt="([^"]+)"/)?.[1]?.length ?? 0, src).toBeGreaterThan(10);
    }
  });

  it("ships an exported PDF with one page per slide (rebuild docs/deck.pdf after editing the slides)", () => {
    expect(pdfPageCount(readFileSync(join(ROOT, "docs/deck.pdf")))).toBe(slides.length);
  });

  it("ships the export's slide text (deck/meta.json) for the current slides", () => {
    const meta = JSON.parse(read("deck/meta.json")) as { text: string }[];
    expect(meta.length).toBe(slides.length);
    const headings = slides.map((s) => s.match(/<h[12][^>]*>([^<]+)</)?.[1]?.toUpperCase() ?? "");
    expect(meta.map((m, k) => m.text.includes(headings[k]!))).toEqual(slides.map(() => true));
  });

  it("uses no em dash in slide text", () => {
    expect(slides.filter((s) => slideText(s).includes("—"))).toEqual([]);
  });
});

describe("deck PDF page count", () => {
  it("counts pages and not the page tree (regression guard for the check itself)", () => {
    expect(pdfPageCount(Buffer.from("<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type/Page >>", "latin1"))).toBe(2);
  });
});

describe("deck number check", () => {
  it("finds a number that is not in the sources (regression guard for the check itself)", () => {
    const known = numbersIn("118 tests, 10,000 runs, 97.83 %");
    const found = [...numbersIn(slideText('<p>119 tests at 10,000 runs</p><div class="chrome"><span>x</span><span>03 / 10</span></div>'))];
    expect(found.filter((n) => !known.has(n))).toEqual(["119"]);
  });
});
