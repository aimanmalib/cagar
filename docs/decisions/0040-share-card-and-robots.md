# 0040 — The share card shows the product in frames, and robots.txt names the link-preview crawlers

Date: 2026-11-27 · Status: accepted

## Context

After ADR 0038 and 0039 the pages use the generated design tokens and the home page opens on the product in a phone
and a browser frame, but the share card a link preview shows was still the old one: the old colors, a bar drawing,
and a font loaded from a font CDN at render time. `brand/jana-aset.py` also read hex colors from `globals.css`, which
now maps its names to token variables, so the script could no longer run. The site answered `/robots.txt` with no
crawler group of its own.

## Decision

- The share card (`web/src/app/opengraph-image.png`, 1200 × 630) is the home page's first screen in small: the mark
  and name, the headline and the tagline from `locales/en.json` on the left; on the right a tinted slab with the real
  hold receipt in a browser frame (bar text = `home.hero.browserBar`) running off the right edge and the real guest
  checkout in a phone frame in front of it. The pictures are the light captures under
  `web/src/components/home/shots` (made by `tools/device-shots.py`, ADR 0039).
- `brand/jana-aset.py` inlines `web/src/app/token.css`, the self-hosted Figtree from `web/src/app/fonts` and the
  captures as data URLs, so nothing is typed twice and nothing is fetched from the network. A card over 300 KB (the
  WhatsApp preview limit) is reduced to a palette; still too big stops the script.
- `web/src/app/robots.ts` serves robots.txt: a group for the link-preview crawlers listed in `config/cagar.json`
  `web.previewBots` (validated by `scripts/lib/config.ts`: a non-empty list of crawler names) that may fetch every
  page, then `User-agent: *` with the same allowance. The named group is there so share cards keep working if the
  `*` group is ever closed. Indexing is unchanged: the `X-Robots-Tag` header from `deploy/hos.env` still decides it.

## Checks

- `scripts/lib/share-assets.test.ts`: the card is a 1200 × 630 PNG under 300 KB, and the script names the token
  file, the font and both captures and contains no URL.
- `web/src/lib/robots.test.ts`: the two groups in order, and the configured names are crawler names.
  `scripts/lib/config.test.ts`: an empty list or a name with a space is refused.
- After deploy: `/robots.txt` on the live site lists the eight crawlers and `User-agent: *`, and the share metadata
  check passes.

## Undo

Revert the commit: the previous card comes back, `/robots.txt` returns to the platform default, and
`web.previewBots` is ignored by the previous code. Run `brand/jana-aset.py` only after reverting, as the old script
reads colors `globals.css` no longer has.
