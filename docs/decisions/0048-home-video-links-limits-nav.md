# 0048 — Home page: YouTube demo video, slides and source links, known limits, one-line nav

Date: 2026-12-06 · Status: accepted

Amends: ADR 0039 (home page story), ADR 0011 (web settings).

## Context

Judges land on `/` first. The Demo section could only play a video file (`web.videoUrl` in a `<video>` element), but
the demo video will be published on YouTube, whose watch links do not play in a video element. The hero had no way to
the slides or the source, the README's known limits were not on the site, and on phones the six-link nav wrapped onto
two or three rows above the hero.

## Decision

- `web/src/lib/video.ts` reads `web.videoUrl`: a YouTube watch, share (`youtu.be`), Shorts or embed link becomes the
  privacy-enhanced `https://www.youtube-nocookie.com/embed/<id>?rel=0` player in a 16:9 iframe (lazy, with a title,
  fullscreen allowed); any other https URL stays a `<video>` file; empty, non-https or id-less addresses show nothing.
  No CSP change is needed: the policy has no `default-src` or `frame-src`, and `frame-ancestors 'none'` only stops other
  sites framing ours.
- New `web.deckUrl` (validated as an https URL) and the existing `web.repoUrl` are two quiet text links under the hero
  buttons. Both point at the GitHub repository and answer once it is public.
- A "What it does not do yet" section before the questions lists the README's Limitations from
  `home.limits.items` in the locale files (EN + BM, file order), so a limit is added or removed there without code.
- The nav stays on one line at every width: links that do not fit scroll sideways inside the bar (no scrollbar, a
  32 px edge fade under 520 px, 44 px touch targets), and the current screen's link is scrolled into view.
- The accessibility audit excludes the YouTube iframe (`THIRD_PARTY_FRAMES` in `e2e/a11y.ts`): axe reported
  `aria-prohibited-attr` on YouTube's own `#movie_player`, markup we do not write. `pages.spec` checks the iframe
  element's title and nocookie address instead.

## Undo

Revert this commit. Setting `web.videoUrl` back to `""` alone removes the player; dropping `<Limits />` from
`web/src/app/page.tsx` removes the section; restoring `flex-wrap: wrap` on `.nav` brings back the wrapping nav.
