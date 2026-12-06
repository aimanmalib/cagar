import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The slide deck (ADR 0021, ADR 0030). deck/kandungan.json is the source; deck/index.html, docs/deck.pdf and
 * deck/meta.json are generated from it, and deck/JANA.json records the generation (PDF hash, source hash, number sources).
 * These checks fail when the source breaks the judging rules or when the generated files no longer match the source.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const sha256 = (rel: string) => createHash("sha256").update(readFileSync(join(ROOT, rel))).digest("hex");

const MAX_SLIDES = 10;
const CRITERIA = [
  "User experience and presentation",
  "Innovation and originality",
  "Technical quality and platform integration",
  "Real-world utility and market potential",
  "Safety, trust and controls",
];

interface Slide {
  jenis?: "kulit" | "biasa" | "angka";
  tajuk: string;
  kriteria?: string;
  lead?: string;
  poin?: string[];
  angka?: { nilai: string; label: string }[];
  gambar?: string;
  kapsyen?: string;
  kaki?: string[];
}
interface Content {
  tajuk: string;
  label?: string;
  sumber: string[];
  slaid: Slide[];
}
interface Generation {
  pdf: string;
  sha256_pdf: string;
  html: string;
  slaid: number;
  kandungan: { fail: string; sha256: string };
  sumber: string[];
}

const content = JSON.parse(read("deck/kandungan.json")) as Content;
const generation = JSON.parse(read("deck/JANA.json")) as Generation;
const slides = content.slaid;

/** The deck's colour tokens from the generated :root block (`--pk-latar`, `--pk-dakwat`, ...). */
function deckTokens(html: string): Record<string, string> {
  const root = /:root\{([^}]*)\}/.exec(html)?.[1] ?? "";
  return Object.fromEntries([...root.matchAll(/--pk-([\w-]+):([^;]*)/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

const HEX = "#[0-9a-fA-F]{6}";
const COLOUR = new RegExp(`^(${HEX}|rgba?\\([\\d.,\\s]+\\)|color-mix\\(in oklab, ${HEX} \\d+%, ${HEX}\\))$`);
/** A value a browser paints as written: no var(), no unresolved light/dark switch, no colour-mix with an empty argument. */
const isConcreteColour = (v: string) => COLOUR.test(v);

/** WCAG 2 contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Every piece of text a slide shows. */
function slideText(s: Slide): string {
  return [s.tajuk, s.kriteria, s.lead, s.kapsyen, ...(s.poin ?? []), ...(s.kaki ?? []), ...(s.angka ?? []).flatMap((a) => [a.nilai, a.label])]
    .filter(Boolean)
    .join("\n");
}

/** Numbers in text, ignoring those inside URLs and hex addresses (the cover links and contract addresses). */
const numbersIn = (text: string) =>
  new Set(
    [...text.replace(/https:\/\/\S+/g, " ").replace(/0x[0-9a-fA-F…]+/g, " ").matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) =>
      m[0].replace(/,+$/, ""),
    ),
  );

/** Page objects in a PDF written without object streams, as Chromium's print-to-PDF writes them. */
const pdfPageCount = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g)?.length ?? 0;

describe("slide deck source", () => {
  it(`has between 2 and ${MAX_SLIDES} slides, a cover first`, () => {
    expect(slides.length).toBeGreaterThanOrEqual(2);
    expect(slides.length).toBeLessThanOrEqual(MAX_SLIDES);
    expect(slides[0]!.jenis).toBe("kulit");
  });

  it("labels every slide after the cover with a judging criterion, and uses all five", () => {
    const labels = slides.slice(1).map((s) => s.kriteria ?? `(slide "${s.tajuk}" has no criterion)`);
    for (const label of labels) expect(CRITERIA).toContain(label);
    expect(new Set(labels)).toEqual(new Set(CRITERIA));
  });

  it("names the event on every slide", () => {
    expect(content.label).toBe("Aevum Builder Challenge #1");
  });

  it("takes every number from the test results, the README or the config", () => {
    expect(content.sumber).toEqual(["docs/TEST-RESULTS.md", "README.md", "config/cagar.json"]);
    const known = numbersIn(content.sumber.map(read).join("\n"));
    const missing = slides.flatMap((s, k) => [...numbersIn(slideText(s))].filter((n) => !known.has(n)).map((n) => `slide ${k + 1}: ${n}`));
    expect(missing).toEqual([]);
  });

  it("points every image at a file in deck/ and gives it a caption", () => {
    const shown = slides.filter((s) => s.gambar);
    expect(shown.length).toBeGreaterThan(0);
    for (const s of shown) {
      expect(existsSync(join(ROOT, "deck", s.gambar!)), s.gambar).toBe(true);
      expect(s.kapsyen?.length ?? 0, s.gambar).toBeGreaterThan(10);
    }
  });

  it("uses no em dash in slide text", () => {
    expect(slides.filter((s) => slideText(s).includes("—")).map((s) => s.tajuk)).toEqual([]);
  });
});

describe("generated deck (regenerate after editing deck/kandungan.json)", () => {
  it("was generated from the current source", () => {
    expect(generation.kandungan).toEqual({ fail: "deck/kandungan.json", sha256: sha256("deck/kandungan.json") });
    expect(generation.sumber).toEqual(content.sumber);
    expect(generation.slaid).toBe(slides.length);
  });

  it("ships the PDF the generation recorded, one page per slide", () => {
    expect(sha256(generation.pdf)).toBe(generation.sha256_pdf);
    expect(pdfPageCount(readFileSync(join(ROOT, generation.pdf)))).toBe(slides.length);
  });

  it("paints concrete theme colours, with ink and accent readable on the background (ADR 0047)", () => {
    const tok = deckTokens(read(generation.html));
    for (const k of ["latar", "dakwat", "aksen", "lembut", "garis"]) expect([k, isConcreteColour(tok[k] ?? "")]).toEqual([k, true]);
    expect(contrast(tok.dakwat!, tok.latar!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tok.aksen!, tok.latar!)).toBeGreaterThanOrEqual(4.5);
  });

  it("ships the HTML deck and the export's slide text for the current slides", () => {
    const html = read(generation.html);
    expect(html.match(/<section class="slide[^"]*"/g)?.length).toBe(slides.length);
    const meta = JSON.parse(read("deck/meta.json")) as { text: string }[];
    expect(meta.map((m, k) => m.text.toUpperCase().includes(slides[k]!.tajuk.toUpperCase()))).toEqual(slides.map(() => true));
  });
});

describe("deck checks (regression guards for the checks themselves)", () => {
  it("counts pages and not the page tree", () => {
    expect(pdfPageCount(Buffer.from("<< /Type /Pages /Count 2 >> << /Type /Page >> << /Type/Page >>", "latin1"))).toBe(2);
  });

  it("finds a number that is not in the sources, but not one inside a link or an address", () => {
    const known = numbersIn("118 tests, 10,000 runs, 97.83 %");
    const found = numbersIn(slideText({ tajuk: "119 tests at 10,000 runs", kaki: ["https://x.test/42", "HoldVault 0x90ea…3c4a"] }));
    expect([...found].filter((n) => !known.has(n))).toEqual(["119"]);
  });
  it("rejects theme values the generator could not resolve", () => {
    const broken = deckTokens(":root{--pk-latar:var(--if-light, color-mix(in oklab,  3%, ));--pk-aksen:initial var(--if-dark, color-mix(in oklab,  45%, ))}");
    expect([broken.latar, broken.aksen].map((v) => isConcreteColour(v ?? ""))).toEqual([false, false]);
    expect(["#fffcf6", "rgba(244,241,234,.22)", "color-mix(in oklab, #181818 72%, #fffcf6)"].map(isConcreteColour)).toEqual([true, true, true]);
    expect(contrast("#f4f1ea", "#ffffff")).toBeLessThan(4.5);
  });
});
