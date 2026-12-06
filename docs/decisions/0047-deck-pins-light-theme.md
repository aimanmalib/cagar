# 0047 — The deck pins the light theme from the base tokens

Date: 2026-12-06 · Status: accepted

Amends: ADR 0030 (generated slide deck), ADR 0038 (generated tokens with a light/dark switch).

## Context

The deck generator reads plain `:root` custom properties from the theme files listed in `deck/kandungan.json` and
resolves `var()` itself; it does not evaluate media queries or the app's light/dark switch. Since ADR 0038 the app's
`--paper` and `--held` are written as `var(--if-light, …) var(--if-dark, …)` around `color-mix()` of tokens that live in
`web/src/app/token.css`, which the deck did not list. The generator therefore wrote `--pk-latar` and `--pk-aksen` as
invalid values (`color-mix(in oklab,  3%, )`), the browser dropped them, and every page of `docs/deck.pdf` was exported
with no background: the fallback cream ink (`#f4f1ea`) sat on white. The deck's checks only compared hashes and text,
so nothing failed.

## Decision

- `deck/kandungan.json` lists `web/src/app/token.css` first, so the base colours resolve.
- `deck/tema.css` maps the generator's names to the light theme's base tokens directly: `--paper` = `--terang-latar`,
  `--ink` = `--terang-teks`, `--accent` = `--aksen`, `--muted` = 72 % ink on paper, `--line` = `--terang-sempadan`.
  Colours still change in `token.css`; the deck follows on the next generation.
- `scripts/lib/deck.test.ts` reads the generated `:root` block and fails when any of the five colour tokens is not a
  concrete colour (hex, `rgb()`, or `color-mix()` of two hex values), or when ink or accent is below 4.5:1 on the
  background. It fails on the deck generated before this change.

Measured after regeneration: all ten PDF pages are filled `#fffcf6`; ink `#181818` on it is 17.3:1, accent `#2f3fa8`
is 8.6:1.

## Undo

Remove `token.css` from the deck's theme list and the five colour lines from `deck/tema.css`, then regenerate; the
test above will fail until the generator resolves the switch itself.
