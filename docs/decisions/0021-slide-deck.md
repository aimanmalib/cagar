# 0021 — Slide deck in `deck/`

Date: 2026-11-22 · Status: accepted

> Superseded in part by [0030](0030-generated-slide-deck.md): the source is now `deck/kandungan.json` and the HTML, PDF and
> slide text are generated from it. The rules below (criteria labels, numbers from the sources, at most 10 slides) still apply.

## Context

PRD §8 D1–D5: a deck of at most 10 slides, each labelled with one of the five official judging criteria, every number
taken from `docs/TEST-RESULTS.md`, text at least 24 px on a 1920 px slide, clickable links, and the same file in the
repository (`deck/` and `docs/deck.pdf`) and wherever else it is handed in. The Aevum testnet cycles (PRD A1, A4) are
still waiting for testnet tokens, so the numbers available today were measured on local chains and on a local fork of
Aevum testnet.

## Decision

- **One HTML file is the source.** `deck/index.html` holds the ten slides on a fixed 1920 × 1080 stage
  (`deck/studio.css`, `deck/studio.js`); `deck/img/` holds crops of the browser-suite screenshots of the real app (no
  generated images). There is no separate `slides.yaml`: a second copy of the text would drift from the slides.
- **Colours from the product.** The slide palette is the web app's own tokens (`web/src/app/globals.css`): ink, paper,
  and the held / charged / returned colours.
- **A test keeps it honest.** `scripts/lib/deck.test.ts` (vitest, runs in the gate) fails when the deck has more than
  10 slides, when a slide label is not one of the five criteria or a criterion is missing, when the `NN / NN` counter
  is wrong, when a number on a slide (text or image alt text) does not appear in `docs/TEST-RESULTS.md`, `README.md` or
  `config/cagar.json`, when an image file is missing or has no alt text, or when slide text has an em dash.
- **Every slide that shows a measured number says where it was measured** ("local fork of Aevum testnet"). After the
  Aevum testnet cycles and the drill on Aevum (A4) are recorded, the numbers and the cover are updated from
  `docs/TEST-RESULTS.md`, and only then is the PDF exported to `docs/deck.pdf`. Exporting now would add a binary to
  history that is replaced within days.
- **Link check later.** The deck links to the hosted demo and the repository. Both answer only after the hosted demo
  is deployed (A2) and the repository is public; the link check runs on the final export.

## Update 2026-11-23: Aevum numbers and the PDF

After A4 the deck took its numbers from the Aevum sections of `docs/TEST-RESULTS.md`: the cover counts the drill on
Aevum (6 of 6 stopped), slide 4 is cycle (a) on Aevum, slide 8 lists the pinned addresses, and slide 9 adds a row
measured on the live site (5.5 s median to show a hold, 10 of 10 expired holds returned within 36 s, median gas of a
guest hold). The checkout, receipt and cover images come from the live site (`tools/readme-shots.mjs --page` for
read-only pages); the host board and the agent console stay from the local fork, because the live host board has no
open hold to show, and their captions say so. The PDF is now exported to `docs/deck.pdf` (vector, one page per
slide, links kept), and `scripts/lib/deck.test.ts` fails when its page count differs from the slide count, which is
the usual sign that the slides were edited without exporting again. The export also writes `deck/meta.json` (each slide's text
and links, which the submission checker reads for its number, wording and link checks); it is committed, and the test
fails when it has a different slide count or misses a slide's heading. The PPTX (one image per slide plus links and
hidden text) is not committed; it is attached to the release. Link check: the repository link answers only once the
repository is public, so it runs on the final export.

## Consequences

- Editing a slide means editing HTML; the PDF and PPTX are built from it with a headless browser (vector PDF, one page
  per slide).
- The number test accepts any number that appears anywhere in the three sources, so it catches invented numbers, not
  a real number used in the wrong place. Each slide's footnote names the measurement it comes from.

## How to undo

Delete `deck/` (with `deck/meta.json`), `docs/deck.pdf` and `scripts/lib/deck.test.ts`, and the PDF link in the README's file table; nothing
else reads them.
