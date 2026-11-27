# 0039 — The home page tells the judge path with the product in device frames

Date: 2026-11-27 · Status: accepted

## Context

After ADR 0038 the home page had the new tokens but its old structure: a hero of text beside the hold slip, a guide
with a bar down its left side, three step cards, a grid of counts and three cards under the hood. Nothing on the first
screen showed the product itself, and a judge with a question (do I need a wallet, where is the money, what can an
agent do) had to read the README to find the answer. The entry's visual direction (the author's "product in a frame"
kit) asks for the real product in a phone and a browser frame on the first screen, a live data slot with designed
states, a questions section and a demo section, in both languages and both themes.

## Decision

- The page is one story in order: hero, the problem with one hold drawn to scale, the three steps with the guide,
  the live counts, what it runs on, questions, demo. Every section after the hero is a band: the heading and its
  short text in the left column, the content in the right one (one column on a phone). No content was removed and
  no fact was added: the problem text and every answer come from the README.
- Hero: the title's sentences are set as lines that come in once (the only motion that is not a reply to a press,
  with the stage and a three-beat live dot; `prefers-reduced-motion` turns it off), the lede, a filled button to place
  a demo deposit and an outlined one to the judge path, a live line from the indexer, and the stage.
- The stage is CSS only (no device artwork): a browser frame with a hold receipt read from Aevum testnet, and a phone
  frame with the guest checkout in front of it. The pictures are real captures of the running site made by
  `tools/device-shots.py`, a light and a dark one each; CSS shows the one for the theme in force. The browser frame
  shows a receipt instead of the host board that was planned: on the live site the board is usually empty between
  demos, while the newest captured hold's receipt always shows a real itemized charge checked against the chain.
- The counts are polled once (`useLiveCounts`) for both the hero line and the Live section. The slot has four states
  named as in the entry kit (`data-status` = `muat` loading, `ada` data, `kosong` empty, `ralat` error), and
  `?keadaan=muat|kosong|ralat` forces one so each can be seen and tested. Empty invites the first hold; error says
  the counts come back on the next refresh.
- Questions are the `home.faq.items` object in the locale files, rendered in file order, so a question is added or
  removed without code. Demo links the stay and the agent console and shows the one-command Docker demo;
  `web.videoUrl` in `config/cagar.json` (validated: empty or https) adds a video, and empty shows none.
- The steps stay numbered, because the guide says step 2 charges the hold placed in step 1. The guide loses its
  side bar; "under the hood" becomes a ledger of rows instead of three cards. The hold slip no longer animates.
- Home styles move out of `globals.css` into `home.css` and `home-sections.css`, sized from the token spacing unit.

## Checks

- `e2e/pages.spec.ts` (every project, English and Malay, light and dark): two frames whose visible picture loaded
  with the alt text of the chosen language, the live slot in a data state, every question opened without sideways
  scrolling, six section headings, axe-core clean; and the forced `kosong` and `ralat` states.
- `scripts/lib/device-shots.test.ts`: four WebP captures under 60 KB, imported by the stage, described in both
  languages. `scripts/lib/config.test.ts`: `web.videoUrl` empty or https.

## Undo

Revert the commit. The old home components and their styles come back with it; nothing outside `/` depends on the
new files, and `web.videoUrl` is ignored by the previous code.
