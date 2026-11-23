# Third-party notices

## Based on Aevum Starter Kit (MIT, PQA Labs)

Cagar started from a copy of [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) at commit
`e87bcff10fbaffcc920df658b2fdf79b4586b277` (2026-11-19), without its git history. The kit is MIT licensed,
copyright (c) 2026 PQA Labs; its license text is kept unchanged in [LICENSE](LICENSE). Files taken from the kit
include `packages/aevum`, the `Makefile` fork and deploy targets, `tools/check-shanghai.mjs`, the relayer route and
the Next.js app under `web/`; later commits change them. See `docs/decisions/0001-start-from-aevum-starter-kit.md`.

The project builds on the open-source projects below. None of their code is copied into this repository: the
Solidity libraries are git submodules that keep their own LICENSE files, and the JavaScript packages are installed
from npm.
## Slide deck (`deck/`)

`deck/index.html` and `docs/deck.pdf` are generated from `deck/kandungan.json` by the author's slide generator, which is not part of this repository
(its name and version are in `deck/JANA.json`); its layout and print rules are not stored here. Colours come from the
web app's tokens; fonts are embedded in the generated files.

| Asset | Author | License |
|---|---|---|
| Schibsted Grotesk `deck/fonts/schibsted-grotesk-latin.woff2` (Latin subset) | The Schibsted-Grotesk Project Authors | SIL Open Font License 1.1 (`deck/fonts/OFL-schibsted-grotesk.txt`) |
| IBM Plex Mono | IBM | shared with the demo film, see below |

## Solidity libraries (`contracts/lib`, git submodules)

| Project | Version | License | Source |
|---|---|---|---|
| forge-std | v1.9.6 | MIT or Apache-2.0 | https://github.com/foundry-rs/forge-std |
| OpenZeppelin Contracts | v5.1.0 | MIT | https://github.com/OpenZeppelin/openzeppelin-contracts |

## JavaScript packages (direct dependencies)

| Package | Version | License | Used in |
|---|---|---|---|
| next | 16.4.3 | MIT | web |
| react, react-dom | 19.2.0 | MIT | web |
| @rainbow-me/rainbowkit | 2.2.11 | MIT | web |
| wagmi | 2.19.5 | MIT | web |
| @tanstack/react-query | 5.90.2 | MIT | web |
| viem | 2.57.12 | MIT | web, examples, packages/aevum |
| tsx | 4.23.15 | MIT | examples (dev) |
| typescript | 5.9.3 | Apache-2.0 | all (dev) |

Their own dependencies carry their own licenses. To list them all, run `pnpm licenses list` in the repo root.

## Demo film (`demo/video/`)

| Asset | Author | License |
|---|---|---|
| Music `assets/music/bed.mp3` | Sascha Ende, [ende.app](https://ende.app) | CC BY 4.0 (credited on the film's end card) |
| Barlow `assets/fonts/barlow-*.woff2` | Jeremy Tribby | SIL Open Font License 1.1 |
| IBM Plex Mono `assets/fonts/plex-mono-500.woff2` | IBM | SIL Open Font License 1.1 (`assets/fonts/OFL-ibm-plex-mono.txt`) |

The film is rendered with [Hyperframes](https://hyperframes.heygen.com) and animated with GSAP (loaded at render time,
not stored here).
