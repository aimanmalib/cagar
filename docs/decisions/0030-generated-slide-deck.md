# 0030 — The slide deck is generated from one content file

Date: 2026-11-23 · Status: accepted · Supersedes part of [0021](0021-slide-deck.md)

## Context

ADR 0021 kept the deck as hand-written HTML (`deck/index.html` with `deck/studio.css` and `deck/studio.js`) and exported
the PDF with a separate script. Nothing recorded which source text a given `docs/deck.pdf` came from, and the copies
handed in (the PDF beside the submission, the `gh-pages` branch) could only be compared by hand. The author's other
event entries now use one slide generator that writes the deck, the PDF and a record of the generation, so the same
checks apply to every entry.

## Decision

- **`deck/kandungan.json` is the source.** It holds the event label, the number sources, the theme files and the ten
  slides (cover, bullet slides with an optional screenshot from `deck/img/`, and one slide of measured numbers). Its key
  names (`tajuk`, `slaid`, `poin`, `kriteria`, `kapsyen`, `kaki`, `sumber`) are the generator's schema, so they stay as
  they are; every value is English.
- **Generated files.** The generator writes `deck/index.html` (one self-contained file: CSS, fonts and screenshots
  embedded, arrow keys to move), `docs/deck.pdf` (vector, one page per slide, links kept), `deck/meta.json` (each
  slide's text and link positions) and `deck/JANA.json` (generator version, time, PDF SHA-256, content-file SHA-256,
  number sources, theme tokens). It writes nothing to the repository unless every check passes: every number on a slide
  appears in `docs/TEST-RESULTS.md`, `README.md` or `config/cagar.json`; no network request while printing; no slide
  overflows; no console error.
- **Look from the product.** `web/src/app/globals.css` is read first, then `deck/tema.css`, which maps the app's tokens
  to the generator's names (accent = `--held`, muted = `--ink-3`) and embeds the app's fonts: Schibsted Grotesk
  (`deck/fonts/`, Latin subset, OFL) and IBM Plex Mono (shared with the demo film).
- **The test checks the record.** `scripts/lib/deck.test.ts` now reads `deck/kandungan.json` and `deck/JANA.json`. It
  fails when a slide after the cover has no judging criterion or a criterion is missing, when there are more than
  10 slides, when a number is not in the three sources, when an image is missing or has no caption, on an em dash, and
  when the generated files are stale: the content file's SHA-256 differs from the one recorded, `docs/deck.pdf` differs
  from the recorded SHA-256, or the page count, HTML sections or `meta.json` headings do not match the slides.
- The generator's layout has three slide kinds, so the two comparison tables (agent budget versus hold mandate; Aevum
  feature versus where Cagar uses it) and the SDK code sample became bullet points. The receipt screenshot replaced the
  host board, which came from a local fork. The numbers slide keeps six of the nine measurements; all of them stay in
  `docs/TEST-RESULTS.md` and the README.

## Regenerating

Edit `deck/kandungan.json`, run the generator against the repository root, commit the five generated files with the
content change. `cd scripts && npx vitest run lib/deck.test.ts` tells you if one was left behind.

## How to undo

Restore `deck/index.html`, `deck/studio.css`, `deck/studio.js`, `deck/img/host.png`, `deck/meta.json`, `docs/deck.pdf`
and `scripts/lib/deck.test.ts` from the commit before this one, and delete `deck/kandungan.json`, `deck/JANA.json`,
`deck/tema.css` and `deck/fonts/`. Nothing else reads them.
