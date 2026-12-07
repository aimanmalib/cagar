import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The AI disclosure keeps only statements that have a record: the coding agent, the model behind the booking agent
 * and the cloned narration voice. Claims about the author's review or approval had no record and were removed; this
 * keeps them from coming back in either file.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const readmeSection = (readme: string) =>
  readme.split(/^## AI disclosure\s*$/m)[1]?.split(/^## /m)[0]?.replace(/\s+/g, " ") ?? "";

const texts = () => ({
  "README.md": readmeSection(read("README.md")),
  "docs/AI_USAGE.md": read("docs/AI_USAGE.md").replace(/\s+/g, " "),
});

const UNRECORDED = [/approved/i, /reviewed the results/i, /chose the idea/i];
const RECORDED = [/Claude Code/, /Claude Haiku 5\.5/, /cloned with ElevenLabs/];

describe("AI disclosure", () => {
  for (const [file, text] of Object.entries(texts())) {
    it(`${file} states the recorded uses of AI`, () => {
      expect(text.length).toBeGreaterThan(0);
      for (const re of RECORDED) expect(text, `${file} ${re}`).toMatch(re);
    });

    it(`${file} makes no claim about the author's role that has no record`, () => {
      for (const re of UNRECORDED) expect(text, `${file} ${re}`).not.toMatch(re);
    });
  }
});
