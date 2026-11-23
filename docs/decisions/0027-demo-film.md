# 0027 — Demo film built from live-site captures

Date: 2026-11-23 · Status: accepted

## Context

The submission needs a narrated demo video of about 80 seconds (PRD §8 V1–V9): the problem on the first frame, the
real product within 12 seconds, burned-in English captions, quiet credited music, real transaction hashes and every
on-screen number taken from `docs/TEST-RESULTS.md`. A raw screen recording is hard to read at 1080p and cannot be
rebuilt after a text change. The submission package expects the film to come from a shared video engine (Hyperframes
compositions narrated in the author's cloned voice) with a build record next to the source.

## Decision

- **The film's source is `demo/video/`**, the folder the engine is pointed at (`demo/` is its root, so it writes
  `demo/video/`): `skrip.json` (nine narration lines; `baca` is what is read aloud when it differs from the
  caption, for numbers, the token name and the product name), `filem.json` (length, start second of each line, scene
  windows, the moments the picture follows, on-screen text), `index.tmpl` + `filem.js` (scenes and camera),
  `garis.json` (the voice), `assets/` (captures, fonts, mark, music). `index.html` is generated.
- **Every screen is a real state of the live site on Aevum testnet**, captured by `tools/video-shots.mjs` (Chromium,
  1280 CSS px at device scale 3, so the camera can push in up to 2× and keep UI text readable). One run walks one
  real lifecycle through the site's demo keys: a 1.00 tUSD8 guest hold, a 0.15 itemized capture, the release, the
  receipt, then the agent console with "Assume the model is compromised" on and a merchant outside the mandate. It
  writes the element boxes it measured to `assets/shots/boxes.json`, which the camera reads.
- **Each frame is a pure function of time** (one paused GSAP tween calls `seek(t)`), so a render is reproducible.
  Moments the picture follows (a word of the narration) are stored as seconds in `filem.json`, measured from the
  voice's character timings in `work/suara/*.json`.
- **The narration audio is kept** in `demo/video/work/suara/` with the hash the voice tool checks; rebuilding with
  unchanged text makes no new speech.
- **Look** = the deck's dark slides (ink `#18203a`, the app's held/charged/returned colours, Barlow and IBM Plex
  Mono, both SIL OFL). Music: Sascha Ende, ende.app (CC BY 4.0), credited on the end card, entering when the product
  appears and kept at least 10 dB under the voice.
- Build output (`demo/video/out/`, `demo/video/demo.mp4`, `demo/video/.hyperframes/`) is not tracked. The finished
  file is published by the author (YouTube, unlisted); `demo/video/JANA.json` records its SHA-256 and loudness (its field names are the engine's record format, not prose).

## Consequences

- A text or timing change is an edit of `filem.json`/`skrip.json` and an engine rebuild, not a new tool. A changed
  narration line costs one new speech line.
- New captures need the camera targets checked again: boxes come from `boxes.json`, but a few targets in `filem.js`
  (the progress row, the toggle) are fixed CSS positions of the current layout.
- The capture run spends test tokens through the demo keys (one guest hold, one capture, one release) and is
  limited by the relayer's demo-guest-per-IP-per-day cap (`relayer.demoGuestPerIpPerDay`).
- Undo: revert the commit; nothing else reads `demo/video/`.
