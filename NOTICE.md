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
## Slide styles (`deck/`)

`deck/studio.css` and `deck/studio.js` follow the layout of the "studio" template in
[frontend-slides](https://github.com/zarazhangrui/frontend-slides) (MIT) at commit `9906a34`: a fixed 1920 × 1080
stage, the type scale and the print rules. They were written from that template's description; no file from that
repository is copied.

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
