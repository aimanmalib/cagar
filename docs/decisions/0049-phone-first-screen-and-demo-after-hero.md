# 0049 — Phone first screen: main button before the product, demo right after the hero, nav scroll hint

Date: 2026-12-07 · Status: accepted

Amends: ADR 0039 (home page story order), ADR 0048 (nav edge fade).

## Context

On an iPhone 13 (WebKit, 390 × 664 viewport) the first screen of `/` showed the header, the three-line title and the
top of the device frames. The lede started at 737 px and "Place a demo deposit" at 936 px (EN; 964 px in BM), so a
visitor on a phone saw no sentence saying what Cagar does and no button until they scrolled past the frames. The demo
video sat in the last section, about 7,400 px down. The nav's 32 px fade at the right edge was the only sign that the
six links scroll, and it stayed on even after the last link was in view.

## Decision

- Under 960 px the device stage no longer moves above the text (`order: -1` removed): title, lede, the two buttons,
  then the frames. Under 430 px the title is set at 0.6 × the phone h1 token (32 px instead of 38 px); under 960 px
  the hero gaps shrink and the lede is set at body size. Desktop layout is unchanged.
- The Demo section (video, the two ways in, the Docker command) moves from the end of the page to straight after the
  hero. The story then reads promise, demo, problem, steps, live counts, under the hood, limits, questions. Section
  count is unchanged.
- The nav sits in a `.nav-wrap` that records which ends still hide links (`data-edge` = `start`, `end` or `both`,
  updated on scroll and resize). An end that hides links fades (static CSS mask), and while links remain to the right a
  drawn chevron in the accent colour sits at the right edge. Nothing animates, and there is no `backdrop-filter`.

## Measured

Before and after numbers (WebKit iPhone 13, EN and BM, 390 and 320 px) are in `docs/TEST-RESULTS.md`.

## Rollback

Revert the commit that adds this ADR: `page.tsx` returns `<Demo />` to the end, `home.css` gets back `order: -1` on
`.stage`, and `Header.tsx` / `globals.css` return to the plain nav with the fixed 32 px fade.
