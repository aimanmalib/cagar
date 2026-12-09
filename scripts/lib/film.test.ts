import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * demo/video/ is the source of the demo film (ADR 0027). Its on-screen numbers and transaction hashes must come from the
 * measured sources, its narration lines must fit the film, and every screen it shows must be a capture in the folder.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const VIDEO = join(ROOT, "demo/video");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const json = <T>(rel: string) => JSON.parse(read(rel)) as T;

type Film = { tempoh: number; suara: { id: string; mula: number }[]; teks: Record<string, string | number> };
type Script = { baris: { id: string; sari: string; baca?: string }[] };
type Speech = { al: { character_end_times_seconds: number[] } | string };

const film = json<Film>("demo/video/filem.json");
const script = json<Script>("demo/video/skrip.json");
const sources = ["docs/TEST-RESULTS.md", "README.md", "config/cagar.json"].map(read).join("\n");
const text = film.teks;
const B = JSON.parse(String(text.b_json)) as Record<string, [number, number]>;
const T = JSON.parse(String(text.t_json)) as Record<string, number>;

/** Length of a narration line from the voice tool's character timings. */
function speechSeconds(id: string): number {
  const s = JSON.parse(readFileSync(join(VIDEO, "work/suara", `${id}.json`), "utf8")) as Speech;
  // The voice tool stores the alignment as a Python dict literal; the end times are the last number list in it.
  const al = typeof s.al === "string" ? s.al : JSON.stringify(s.al);
  const ends = al.match(/character_end_times_seconds['"]?:\s*\[([^\]]*)\]/);
  if (!ends) throw new Error(`no timings for ${id}`);
  return Math.max(...ends[1]!.split(",").map(Number));
}

describe("demo film source", () => {
  it("is 100 to 150 s long, and every narration line starts in order and ends inside the film", () => {
    expect(film.tempoh).toBeGreaterThanOrEqual(100);
    expect(film.tempoh).toBeLessThanOrEqual(150);
    expect(film.suara.map((s) => s.id)).toEqual(script.baris.map((b) => b.id));
    let end = 0;
    for (const { id, mula } of film.suara) {
      expect(mula, `${id} overlaps the line before`).toBeGreaterThanOrEqual(end);
      end = mula + speechSeconds(id);
      expect(end, `${id} ends after the film`).toBeLessThanOrEqual(film.tempoh);
    }
  });

  it("shows the real product within 12 s of the start", () => {
    expect(B.home![0]).toBeLessThanOrEqual(12);
    expect(B.hook![0]).toBe(0);
  });

  it("says within 10 s that an agent can place the hold and can never pay anyone", () => {
    const reveal = script.baris.find((b) => b.id === "reveal")!;
    expect(reveal.sari).toMatch(/An AI agent can place that hold, and it can never pay anyone\./);
    expect(T.agentcan).toBeGreaterThan(film.suara.find((s) => s.id === "reveal")!.mula);
    expect(T.agentcan).toBeLessThanOrEqual(10);
  });

  it("takes every number on screen and in the captions from the measured sources", () => {
    const shown = Object.entries(text)
      .filter(([k]) => /^(pf_|tx_|lk_|akhir_|bd_|api_)/.test(k) || k === "h_json")
      .map(([, v]) => String(v))
      .concat(script.baris.map((b) => b.sari))
      .join(" ")
      .replace(/0x[0-9a-fA-F]+…?[0-9a-fA-F]*/g, " ")
      .replace(/\btUSD8\b|\bCC BY 4\.0\b|\b44005\b|\b\d{4}-\d{2}-\d{2}\b|^\d · /gm, " ")
      .replace(/\b[1-6] · /g, " ");
    const numbers = [...shown.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
    expect(numbers.length).toBeGreaterThan(3);
    for (const n of numbers) {
      // Whole numbers only: "5.5" must not be found inside "15.5" or "5.55".
      const whole = new RegExp(`(?<![\\d.,])${n.replace(".", "\\.")}(?![\\d]|\\.\\d)`);
      expect(whole.test(sources), `number ${n} is not in TEST-RESULTS, README or config`).toBe(true);
    }
  });

  it("shows only transactions recorded in the test results", () => {
    const results = read("docs/TEST-RESULTS.md");
    const shown = [...String(text.h_json).matchAll(/\/tx\/(0x[0-9a-f]+)…([0-9a-f]+)/g)];
    expect(shown.length).toBeGreaterThanOrEqual(4);
    for (const [, head, tail] of shown) {
      expect(new RegExp(`${head}[0-9a-f]*${tail}\\b`).test(results), `${head}…${tail} is not in TEST-RESULTS`).toBe(true);
    }
  });

  it("shows only 402 and MCP outputs recorded in the test results", () => {
    const results = read("docs/TEST-RESULTS.md");
    const shown = Object.entries(text).filter(([k]) => k.startsWith("api_")).map(([, v]) => String(v)).join(" ");
    const ids = [...shown.matchAll(/(0x[0-9a-fA-F]{4,})…([0-9a-fA-F]{4,})/g)];
    expect(ids.length).toBeGreaterThanOrEqual(4);
    for (const [, head, tail] of ids) {
      expect(new RegExp(`${head}[0-9a-fA-F]*${tail}\\b`).test(results), `${head}…${tail} is not in TEST-RESULTS`).toBe(true);
    }
  });

  it("only shows captures that exist, and every capture has its measured page height", () => {
    const code = readFileSync(join(VIDEO, "filem.js"), "utf8");
    const used = [...code.matchAll(/\{ f: "([\w-]+)"/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(4);
    const boxes = JSON.parse(readFileSync(join(VIDEO, "assets/shots/boxes.json"), "utf8")) as Record<string, unknown>;
    for (const f of used) {
      expect(existsSync(join(VIDEO, "assets/shots", `${f}.png`)), `${f}.png`).toBe(true);
      expect(boxes[f], `boxes.json has no ${f}`).toBeTruthy();
    }
  });

  it("keeps the moments the picture follows inside their scenes", () => {
    const end = film.tempoh;
    for (const [k, t] of Object.entries(T)) {
      expect(t, k).toBeGreaterThan(0);
      expect(t, k).toBeLessThan(end);
    }
    const order = ["hook", "home", "guest", "host", "receipt", "agent", "budget", "api", "proof", "akhir"];
    for (let i = 1; i < order.length; i++) expect(B[order[i]!]![0]).toBeGreaterThan(B[order[i - 1]!]![0]);
  });

  it("credits the music on the end card and carries nothing else there", () => {
    const card = String(text.label_kredit);
    expect(card).toMatch(/Sascha Ende.*CC BY 4\.0/);
    expect(card).not.toMatch(/clone|\bAI\b/i);
    expect(text).not.toHaveProperty("label_ai");
    expect(read("demo/video/index.tmpl")).toContain("{{label_kredit}}");
    const html = readFileSync(join(VIDEO, "index.html"), "utf8");
    expect(html).toContain(card);
    expect(html).not.toMatch(/clone of the author/i);
  });

  it("ships subtitles that match the captions burned into the generated film", () => {
    const html = readFileSync(join(VIDEO, "index.html"), "utf8");
    const burned = [...html.matchAll(/class="clip cap" data-start="([\d.]+)"[^>]*><span>([^<]*)<\/span>/g)].map((m) => m[2]!.replace(/&amp;/g, "&"));
    const srt = readFileSync(join(VIDEO, "captions.en.srt"), "utf8").trim().split(/\n\n/).map((cue) => cue.split("\n").slice(2).join(" "));
    expect(burned.length).toBeGreaterThan(9);
    expect(srt).toEqual(burned);
  });
});
