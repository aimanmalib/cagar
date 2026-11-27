# 0038 — Shared design tokens, self-hosted faces and a dark theme

Date: 2026-11-27 · Status: accepted

## Context

The app had its own palette, Schibsted Grotesk and IBM Plex Mono fetched by `next/font/google` at build time, and a
light theme only. The entry site is being brought in line with the author's shared visual direction: one token set
for type, spacing, paper, ink and a single accent, light and dark, used on every screen.

## Decision

- `brand/rupa-identiti.json` names Cagar's identity: the accent stays the blue the logo, deck and video already use
  (`#2f3fa8`), radius 12 px.
- `web/src/app/token.css` is generated from the house design tokens by the entry kit, with that identity as input. It
  is never edited by hand; to change a value, change the identity file and generate it again. It defines paper, ink,
  accent, border, type sizes, spacing and the dark values, switched by `prefers-color-scheme` or `<html data-tema>`.
- `globals.css` maps the app's existing names onto those tokens (`--paper`, `--ink`, `--held`, …), so components keep
  their class names. Each themed value is written once as `var(--if-light, X) var(--if-dark, Y)`; the dark selectors
  (the same two token.css uses) only flip `--if-light` and `--if-dark`, so no value list is repeated. In dark, `--held` is the accent mixed toward the ink so text and lines on it keep contrast, and
  filled controls take dark text. Charged, returned and bad stay data colors with their own dark values. Measured
  contrast (WCAG): body and muted text 7.4–11.7:1, `--held` 6.5–8.6:1, status colors 4.9–9.5:1 on their surfaces in
  both themes; axe-core's contrast rule checks every screen in both themes in the browser suite.
- Figtree and Geist Mono (SIL OFL 1.1, licences in `web/src/app/fonts/`) are served from this site through
  `next/font/local`; the build no longer fetches fonts from a third party.
- Theme switch: a 44 px toggle button beside EN/BM, pressed = dark, named from the locales. With no choice the page
  follows the system. A choice is kept in the `cagar-theme` cookie and the server writes it as `data-tema` on
  `<html>`, the same way the language cookie works. This replaces the planned `localStorage` plus an inline
  pre-paint script: the cookie gives the right first paint without any inline script, so the nonce policy of ADR 0034
  is untouched.
- The wallet dialog (RainbowKit) takes `var(--held)` and `var(--on-held)` and its light or dark base from the theme
  in force, instead of a literal color.
- Small labels above page titles are no longer uppercase and tracked; the docs life-cycle cards mark their state
  with a dot instead of a thick top border.

## Checks

- Unit: `web/src/lib/theme.test.ts` (system preference, choice, cookie) and `web/src/app/theme-tokens.test.ts`
  (token.css imported first, every custom property defined, both dark selectors identical, faces and licences shipped).
- Browser: `e2e/pages.spec.ts` now runs every screen in English and Malay, light and dark (dark through the system
  preference), asserting the computed `color-scheme`, no sideways scroll, no page error and no axe violation;
  `e2e/theme.spec.ts` presses the switch, reloads, and checks that a light choice holds when the system prefers dark.

## Undo

Revert this commit: `layout.tsx` goes back to `next/font/google`, `globals.css` to its own literal palette, and the
theme switch, `token.css`, `brand/rupa-identiti.json` and `web/src/app/fonts/` are removed. A visitor's leftover
`cagar-theme` cookie is then ignored.
