# 0028 — Share metadata, icons and the AI usage page

Date: 2026-11-23 · Status: accepted

## Context

A link to the live site pasted into a chat or a social post showed no title, no image and no tab icon:
`/favicon.ico` answered 404 and the pages had no `og:*` or `twitter:*` tags. Preview crawlers need an absolute
`og:image` URL, and WhatsApp drops images over 300 KB. The submission package also asks for an `AI_USAGE.md`.

## Decision

- **The images are files in `web/src/app/`** (`favicon.ico`, `icon.png`, `opengraph-image.png`), Next's file
  conventions, so the build bundles them and Next writes the `<link rel="icon">` and `og:image` tags. They are made
  by `brand/jana-aset.py` from `brand/logo.svg`; the share card takes its colors from `globals.css` and its words from
  `locales/en.json`, and the script stops when the card is over 300 KB. `favicon.ico` holds PNG frames (32 and 64 px).
- **The absolute base URL comes from the request** (`web/src/lib/site-meta.ts`): `x-forwarded-host` /
  `x-forwarded-proto` behind the proxy, `http` for `localhost` in the one-command demo. A host header that is not a
  host name is ignored (no base, so the image tag stays relative). The URL is not in config, because the same build
  serves the live site and local demos.
- **One share card in English.** Title and description tags follow the page language; the card image does not.
- **`docs/AI_USAGE.md`** says where AI wrote code, where a model runs inside the product, and what is plain code; the
  README's AI disclosure links to it.
- `scripts/lib/share-assets.test.ts` checks the files (PNG, card 1200 × 630 and ≤ 300 KB, ICO frames) and that the
  layout builds its metadata through `siteMetadata`.

## How to undo

Delete the three image files and return `generateMetadata` in `web/src/app/layout.tsx` to the title and description
only; delete `web/src/lib/site-meta.ts` and its tests. Redeploy.
