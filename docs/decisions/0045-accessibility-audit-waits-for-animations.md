# 0045 — The accessibility audit waits for entrance animations

Date: 2026-12-06 · Status: accepted

Extends: ADR 0037 (automated accessibility audit in the browser suite).

## Context

The gate run for commit `6b8446e` failed one browser test of 142: `pages.spec.ts` home (en, dark) on WebKit iPhone 13,
axe `color-contrast (serious): .hero-line:nth-child(3)`. That commit changed no page. The three hero lines rise from
opacity .3 over 0.9 s, the third after a 280 ms delay, and the backwards fill holds it at .3 during that delay.
`expectNoA11yViolations` audited the page as soon as the screen was ready plus 500 ms, so on a slow runner axe read the
third line while it was still faded. At .3 the light text over the dark paper falls below 3:1; at full opacity it passes,
which is what the earlier gate runs measured.

## Decision

`e2e/a11y.ts` waits, before every audit, for all running animations with a finite iteration count to finish
(`document.getAnimations()`, `Animation.finished`). Infinite animations (the active timeline dot on the stay page) are
skipped because they never settle. The audit still measures the page the visitor ends up seeing; the animation itself and
its colours are unchanged.

`e2e/a11y.spec.ts` reproduces the failing moment on any machine: an init script delays every entrance animation by
10 s, longer than an axe run takes, so the hero lines sit at opacity .3 when the audit starts. With the old helper the
test fails on Chromium 1440 and WebKit iPhone 13 with `color-contrast` on all three lines; with the wait it passes, and
it also asserts that animations were running at load and that every hero line reads opacity 1 after the wait.

## Consequences

Each audit can take up to the length of the slowest entrance animation on the page (about 1.2 s on the home page, the
three-beat pulse at most 6 s) longer. A page with a long finite animation lengthens its test by that much.

## Rollback

Remove the `settleAnimations` call from `expectNoA11yViolations` and delete `e2e/a11y.spec.ts`; the suite returns to
auditing at ready plus 500 ms, with the flaky contrast result on slow runners.
