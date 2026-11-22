# 0021 — Slide deck in `deck/`

Date: 2026-11-22 · Status: accepted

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

## Consequences

- Editing a slide means editing HTML; the PDF and PPTX are built from it with a headless browser (vector PDF, one page
  per slide).
- The number test accepts any number that appears anywhere in the three sources, so it catches invented numbers, not
  a real number used in the wrong place. Each slide's footnote names the measurement it comes from.

## How to undo

Delete `deck/` and `scripts/lib/deck.test.ts`; nothing else reads them.
