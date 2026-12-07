import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../../locales/en.json";
import ms from "../../../locales/ms.json";
import { sentences } from "./sentences";

const SRC = join(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|jsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("sentences", () => {
  it("gives one line per sentence for the hero title in both languages", () => {
    for (const title of [en.home.title, ms.home.title]) {
      const lines = sentences(title);
      expect(lines.length, title).toBeGreaterThan(1);
      expect(lines.join(" "), title).toBe(title.trim().replace(/\s+/g, " "));
      for (const line of lines) expect(line, title).toMatch(/[.!?]$/);
    }
  });

  it("keeps quotes, runs of punctuation and a closing fragment without a stop", () => {
    expect(sentences("Hold it. Charge what's owed!  Done?! And the rest")).toEqual([
      "Hold it.",
      "Charge what's owed!",
      "Done?!",
      "And the rest",
    ]);
  });

  it("leaves a title without a sentence break as one line", () => {
    expect(sentences("Hold the deposit")).toEqual(["Hold the deposit"]);
    expect(sentences("")).toEqual([""]);
  });

  it("ships no regex lookbehind in web source, which Safari before 16.4 cannot parse", () => {
    const hits = sourceFiles(SRC).filter((file) => /\(\?<[=!]/.test(readFileSync(file, "utf8")));
    expect(hits).toEqual([]);
  });
});
