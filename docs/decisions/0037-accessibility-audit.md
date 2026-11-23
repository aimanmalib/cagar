# 0037 — Automated accessibility audit in the browser suite

Date: 2026-11-23 · Status: accepted

## Context

The browser suite (ADR 0014) checked every screen for page errors, sideways scroll, language and the security
headers, but nothing checked accessibility: missing names, broken ARIA, contrast or labels would only be found by hand.

A first run of axe-core over every screen found one rule failing on all of them: `label-content-name-mismatch`
(WCAG 2.5.3, label in name). The language buttons showed "EN" and "BM" but were named "English" and "Bahasa Melayu" by
`aria-label`, so a speech-input user saying "click BM" had no match.

## Decision

- `@axe-core/playwright` (exact version, root dev dependency). `e2e/a11y.ts` runs axe with the WCAG 2.1 A and AA tags
  (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) over the whole page and fails with each violated rule, its impact and
  the first offending elements.
- `e2e/pages.spec.ts` calls it on every screen after the screen is ready, in English and Malay, on Chromium 1440,
  WebKit iPhone 13 and Chromium 320. No rule is disabled and no element is excluded.
- The language buttons' accessible name is their visible text; the full language name moves to `title`, which is the
  button's description.

## Checks

- Before the fix, `scripts/e2e.sh --network anvil -- pages.spec --project chromium-1440`: 18 of 18 screens failed on
  `label-content-name-mismatch` (the regression check).
- After the fix: see `docs/TEST-RESULTS.md`, "Accessibility audit".

## Limits

axe finds the faults a machine can see (about a third of WCAG). Keyboard order, focus visibility in motion and
screen-reader wording still need a person.

## Undo

Remove the `expectNoA11yViolations` call from `e2e/pages.spec.ts`, delete `e2e/a11y.ts` and the dependency. To restore
the old button names, put `aria-label` back in `web/src/components/LangToggle.tsx`.
