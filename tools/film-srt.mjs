// English subtitles (SRT) of the demo film, from the captions the engine burned into it (ADR 0027).
//
//   node tools/film-srt.mjs [demo/video/index.html] [demo/video/captions.en.srt]
//
// Reads each caption clip (data-start, data-duration, text) of the generated index.html, so the file matches the film
// frame for frame. Upload it with the video so players can show or translate the captions.
import { readFileSync, writeFileSync } from "node:fs";

const [src = "demo/video/index.html", out = "demo/video/captions.en.srt"] = process.argv.slice(2);
const html = readFileSync(src, "utf8");
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
const caps = [...html.matchAll(/<div id="cap-[^"]+" class="clip cap" data-start="([\d.]+)" data-duration="([\d.]+)"[^>]*><span>([^<]*)<\/span>/g)]
  .map((m) => ({ start: Number(m[1]), end: Number(m[1]) + Number(m[2]), text: unescape(m[3]) }))
  .sort((a, b) => a.start - b.start);
if (caps.length === 0) throw new Error(`no captions in ${src}`);

const stamp = (s) => {
  const ms = Math.round(s * 1000);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const srt = caps.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join("\n");
writeFileSync(out, srt);
console.log(JSON.stringify({ captions: caps.length, out }));
