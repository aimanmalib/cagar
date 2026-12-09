# 0056 — The demo hold as a strip on the phone's first screen, and a poster before the demo video

Date: 2026-12-09 · Status: accepted

## Context

On a phone (WebKit, iPhone 13) the first screen of `/` held only text: the title, the lede, the agent line, the
stolen-key totals and the main button. The product itself (the device frames, ADR 0039, and the hold drawn to scale,
`HoldSlip`) started below it. On desktop the device frames sit beside the text and are on the first screen.

The Demo section loaded the YouTube player straight away. Until YouTube draws it, the frame is a black box, and screen
captures of the page (ours, and any a reader takes) showed that box. The player also shows YouTube's own labels before
anyone has asked for the video.

## Decision

- **Strip.** The hero gains `HoldStrip` (in `web/src/components/home/HoldSlip.tsx`, no new page or route): one line
  "Deposit held for {merchant}" with the amount held, and one bar split into the charged part and the part that returns
  by itself, each with its amount. It sits between the title and the lede on screens under 960 px and is hidden from
  960 px up, where the device stage is already on the first screen.
- The strip and the problem section's slip both take their numbers from `holdFigures(config)` (`web/src/lib/hold-slip.ts`):
  `guestHold.amount`, the `captureItems` that fit in it, their sum and the rest. Changing the demo amount in config
  changes both; neither holds a number of its own. Text is in `home.strip` in both locale files.
- To keep the agent line, the stolen-key totals and the main button on the first screen with the strip above them, the
  phone hero is tighter under 431 px: title at 0.56 × the phone h1 size (was 0.6), smaller gaps above the body, the agent
  line and the buttons, lede line height 1.4. Measured on WebKit iPhone 13 (390 × 664 visible) and Chromium 320 × 720,
  English and Malay; the figures are in `docs/TEST-RESULTS.md`.
- **Poster.** With a YouTube `web.videoUrl` and a `web.videoPoster`, the Demo section shows the poster (a still of the
  product from the demo film, served from `web/public`) with one "Play the demo video" button. Pressing it swaps in the
  same youtube-nocookie.com player with `autoplay=1`. Nothing from YouTube loads before the press. An empty
  `web.videoPoster` brings back the old behaviour; a video file URL uses the poster as its `poster` attribute.
- `scripts/lib/config.ts` accepts `web.videoPoster` only as empty or a site path to a `.webp`, `.jpg` or `.png` file.

## Consequences

- The phone's first screen shows the product's core idea (held, charged, returned) as a drawing, not only as words.
- The title on phones is slightly smaller. The device frames still follow below on a phone.
- The poster file is named after the film version (`video-poster-v2.webp`); a new film with a new look means a new file
  name, so no cache keeps the old picture.
- One more press before the video plays, the same as any click-to-play player.

## How to undo

Revert the commit, or set `web.videoPoster` to `""` to load the player at once again. The strip is one component in the
hero; removing `<HoldStrip />` from `Hero.tsx` and the phone spacing rules in `web/src/app/home.css` restores ADR 0055's
hero.
