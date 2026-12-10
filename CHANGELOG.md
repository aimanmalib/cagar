# Changelog

All notable changes to this project. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow
[Semantic Versioning](https://semver.org/).

The contracts cannot be upgraded. When a contract defect is fixed, the new deployment's addresses go into
`config/cagar.json` and an entry here names the network, the old and new addresses, and why. Holds in an old vault still
capture, release and expire there.

## [Unreleased]

### Added

- Agent console: a refusal with the revert `MerchantNotAllowed` now carries a "Seen on chain" link to the same refusal
  mined on purpose on Aevum (status 0), with a line that the run itself sent no transaction. The hash and its revert
  live in `config/cagar.json` (`web.agentRefusalTx`, `web.agentRefusal`); other networks show no link.
- Agent console from an empty browser: with no mandate yet, Run reads "Create demo mandate and run" and one click
  creates the demo mandate, waits for its block and runs the task under it (ADR 0057).
- While another visitor's run holds the agent, the console shows the recorded run of the same task in the same mode,
  labelled "Recorded run" with the date it was recorded, instead of a busy error (ADR 0057).
- Daily judge-path smoke test until the end of judging: `scripts/judge-smoke.ts` (guest hold, two itemized captures
  and a release, receipts against `itemsHash`, the agent with the guard off refused by the contract) and
  `deploy/smoke-cron.sh` for the host's cron, with a warning when it fails (`smoke` in `config/cagar.json`, ADR 0057).
- `bash demo/run.sh --help` prints its usage, and `--port` without a value stops with a message. A CI job runs the
  script under the bash:3.2 image (the bash macOS ships) with no network and no Docker (`scripts/check-run-bash32.sh`).

- Home page on a phone: the demo hold as one strip under the title (amount held, charged, returns by itself), drawn
  from the same config numbers as the slip further down, on the first screen with the agent line and the main button
  (ADR 0056).
- Home page Demo section: a still of the product with a "Play the demo video" button in place of the YouTube player;
  the player loads only when pressed (`web.videoPoster`, ADR 0056).
- Home page hero: "An AI agent can place the deposit. It can never pay anyone." under the lede, and the measured
  stolen-key totals (15.00 tUSD8 from a spending budget, 0 from a hold mandate) linked to
  `contracts/test/compare/BudgetVsMandate.t.sol`, on the first screen of desktop and phone (ADR 0055).
- Fork test `contracts/test/fork/KernelMerchant.t.sol`: a Kernel v3.1 smart account, created through the EntryPoint v0.7
  already on Aevum testnet, is a merchant's capture key and charges and releases a real tUSD8 hold in one
  UserOperation; a UserOperation signed by another key is refused (`AA24`). Test only; the contracts are unchanged.
- Home page "Under the hood": a badge per contract read from the explorer by the server (`GET /api/status` `sources`,
  cached `web.sourceCheckSeconds`). "Source verified" once the explorer says so, "Bytecode matches source" until then
  (ADR 0053).
- README "Judges in 2 minutes" step 4: one `curl` to the live merchant API that answers HTTP 402 with a signed hold
  quote, and a "Roadmap" section (audit, multisig registry owner, mainnet, a second token).
- docs/SECURITY-REVIEW.md: Slither 0.11.6 results (0 high, 4 medium, 13 low, 4 informational) with a decision for
  each, and a manual checklist. One real limit, a hold reference that someone else uses first, is added to the README
  "Limitations" and docs/SECURITY.md. No contract changed.
- docs/SECURITY.md "Privacy" (what the chain, the browser and the server each keep) and "Key storage".
- "Measured on Aevum testnet" on the home page, after the three steps: with the agent key stolen, the drill's six
  attacks take 15.00 tUSD8 from a spending-budget wallet and 0 from a hold mandate, and 6 of 6 drill attacks are
  refused on Aevum with the code guard off. The figures live in the locale files; a vitest check compares them with
  docs/TEST-RESULTS.md.
- README "Prior art" rows for the x402 `auth-capture` scheme and the AP2 Payment Mandate, and "How this differs":
  four points, each linked to the line of code or the test that shows it; a vitest check keeps the links on those lines.
- "Building on Aevum: what we measured" in the README, with the requests and answers in TEST-RESULTS: the
  `eth_getLogs` range limit (1,000), the transaction types the chain mines, tUSD8's EIP-712 version, the ERC-4337
  EntryPoint and bundler that answer on testnet, and the kit's notes on account abstraction and ERC-8004, each with
  the line of Cagar code it shapes.
- Unit economics in the README: the measured Aevum gas price (1 gwei) times the measured gas of a hold, a capture and
  the keeper's release, 363,657 gas per deposit, and the mainnet cost as a formula. Three public pages show the same
  hold-and-capture payment in car rental, hotels and EV charging, and the README names the first pilot customer type.
- Spending budget vs hold mandate, measured (ADR 0051): a reference budget wallet under `contracts/test/compare/`
  (never deployed) and a hold mandate get the same `demoMandate` limits and the six injection-drill attacks, with the
  attacker holding the agent key. Budget: 15.00 tUSD8 to the attacker; hold mandate: 0, each attack refused with a
  named revert. A fork copy runs on the real tUSD8. The README comparison table gains a measured column.
- Public CI (`.github/workflows/ci.yml`) on every push and pull request to `main`: contract build with the Shanghai
  opcode check, `forge test` without the Aevum fork suite, TypeScript types across the workspace and the vitest unit
  tests. Actions are pinned by commit, Foundry is the same release as the full gate, and the workflow uses no
  secrets. The CI badge sits in the README badge row.

### Changed

- The source of MerchantRegistry, HoldVault and MandateBook is verified on the Aevum explorer, submitted with
  `scripts/verify-explorer.sh --hantar` once the repository was public. The README table links each contract tab;
  deck slide 8 says so. No contract or address changed.
- README "How this differs" now opens with one paragraph: a capped agent can still send its whole cap to the wrong
  address, and Cagar's agent cannot send money at all. The second "How this differs" paragraph under the budget table
  is folded into that section and the table's notes. Slide 5 of the deck carries the same two sentences.
- Deck slide 7 shows the explorer page of the agent hold refused with `MerchantNotAllowed` on Aevum testnet
  (`0x361b78…199179`). Slides 2 and 5 keep no picture: with one, their text no longer fits the slide.
- The demo guest's hold `guestHold.amount` 1.00 → 0.50 tUSD8, so the same demo balance covers twice as many visitors
  at once; the two demo charges (0.15 + 0.20) still fit and 0.15 goes back. `holdSeconds` stays 600.
- When every demo deposit is in use, the checkout links to the agent console and to the film (`web.videoUrl`) next to
  the sentence that names when the next deposit is free, instead of offering only "use your own wallet".
- `web.videoUrl` points at the 139 s film; `smoke.until` runs the daily judge-path smoke test until 22 Dec 2026.
- `recycle.guestTarget` 5.00 → 12.00 tUSD8: when the demo guest runs low, everything the demo merchants have captured
  goes back to the guest for the judging days instead of stopping at 5.00 (ADR 0020).
- `balanceWatch.guestTokenBelow` 1.00 → 3.00 and `ownerTokenBelow` 1.50 → 4.50: the monitor warns while three holds
  are still possible (ADR 0054).
- Demo film v2.1: the explorer log scene starts below the explorer's "contract must be verified" banner, the agent
  screens were taken again on the live site after the code-span fix, and the proof card says 134 contract tests.

- Home page: the problem and the hold drawn to scale come before "Try it yourself"; step pictures load eagerly;
  "Under the hood" and "What it does not do yet" take less height; the hero stage shows one hold as a bar (ADR 0053).

- Demo film v2 (115 s, ADR 0050): block explorer pages of the hold, the `Captured` log and the revoke, two itemized
  lines in one capture, the keeper's `releaseExpired`, the agent mandate revoked through the relayer and then refused
  with `MandateRevoked`, and the `verify-explorer.sh --check` result. `tools/video-shots.mjs` gains the `explorer`
  step and the revoke run.
- The home page's Demo section and the README video link now play demo film v2 (115 s) in place of the 79 s film
  (`web.videoUrl`).
- The demo film's end card now carries the music credit only (`label_kredit` in `demo/video/filem.json`).
- Home page on phones: the lede and "Place a demo deposit" now sit on the first screen, before the device frames
  (main button bottom 984 → 523 px on an iPhone 13). The Demo section (video and the Docker command) moves to straight
  after the hero. The nav marks the end that still hides links with a fade and a chevron (ADR 0049).
- Per-visitor caps for the judging window: 20 agent runs and 20 demo mandates per IP per day, 40 demo guest holds,
  150 agent runs a day in total. One run measured at $0.00114 of model use at most (ADR 0052).

### Fixed

- Home page on a phone: the hold bar cut a narrow segment's word to "Retu". A segment now shows its word and amount
  only when they fit and is left empty otherwise; the bar reads the full amounts to screen readers. The hero's slides
  link opens the deck PDF on GitHub Pages.
- A fourth visitor pressing "Use demo guest" in the same minute got "Too many requests": the relayer's per-payer
  window counted every visitor of the shared demo guest together. Demo holds now skip that window and stay limited
  per visitor IP, by the daily cap and by the demo guest's balance (ADR 0058).
- "Use demo guest" with an empty demo wallet names the real time the next hold is free (from the guest's open holds,
  plus one keeper round) or says the wallet is being refilled, instead of "try again in a few hours". The checkout no
  longer offers "Place another hold" when the wallet cannot cover one (ADR 0054).
- Agent console: a code span the model writes (`` `MandateRevoked` ``) is shown in the mono face, not as raw backticks;
  a lone backtick is dropped, as for `**` bold.

- The README's command for the spending-budget comparison (`--match-contract BudgetVsMandate`) also picked up the fork
  copy and failed one test without an RPC; it is now `forge test --match-path 'test/compare/*' -vv` (8 passed from a
  clean clone).
- The README called legacy (type 0) "the only kind Aevum takes". Aevum testnet also mines type 2 (15 of the latest
  50 transactions); the row now says Cagar sends legacy transactions as the starter kit does.
- At an agent run cap the console replays a recorded run of the same preset (or the same words) in the same mode,
  guard on or off, instead of the newest run of any task; with no such recording it says so and shows no run
  (`limit_no_recording`, ADR 0052).
- "Use demo guest" with a demo guest wallet below one hold shows `demo_guest_low` in the page's language instead of
  the token's revert, and does not use up the visitor's demo holds.
- The model's `**bold**` renders as bold in the agent transcript instead of showing the asterisks.

## [1.0.1] - 2026-12-07

### Added

- The demo film (79 s) is published: the home page's Demo section plays it from `web.videoUrl` in
  `config/cagar.json`, and the README links it at the top.
- Home page: the Demo section plays a YouTube `web.videoUrl` in the youtube-nocookie.com player; the hero links the
  slides (`web.deckUrl`) and the source; a "What it does not do yet" section lists the README's limits in EN and BM;
  the nav stays on one line on phones and scrolls sideways. ADR 0048.
- A host cron job (`deploy/recycle-cron.sh`) keeps the live demo funded: it returns captured tUSD8 to the demo guest
  below `recycle.guestBelow` and tops a demo capture key below `balanceWatch.captureGasBelow` up from the relayer
  (`scripts/topup-gas.ts`). `deploy/monitor.sh` now warns once when the relayer, a capture key, the demo guest or the
  demo owner drops below its `balanceWatch` threshold (`scripts/balances.ts`). ADR 0044.
- `scripts/verify-explorer.sh` prepares the explorer source verification of the three contracts without sending it;
  `--check` (now in the test gate) compiles each input again and compares it with the bytecode on Aevum, and
  `--hantar` submits only once the repository is public. ADR 0046.
- README "Who pays, and the path to mainnet": the merchant pays, a per-capture fee stated as an untested hypothesis,
  distribution through the SDK, the 402 handshake and the MCP server, and three steps to mainnet. "The problem" cites a
  second public source on how long refundable deposits take to come back. Slide 2 carries both; the deck is regenerated.
- README for judges: "Judges in 2 minutes", a table of the seven judging criteria and where to look, the architecture
  diagram, the environment variables, the deployed commit, the real clone URL and a link to the slides PDF. Tests keep
  the diagram equal to `docs/ARCHITECTURE.md` and the variable table equal to `.env.example`. Test counts measured
  again on the full CI gate (126 contract tests, 144 browser runs) in the README, the badge, the test results and
  slide 9.

### Fixed

- The hero title no longer splits its sentences with a regex lookbehind, which Safari before 16.4 cannot parse; the
  page chunk that carried it failed to load there. A unit test keeps lookbehinds out of the web source.
- The agent console's Revoke button failed with `owner_out_of_gas` on the live demo: the demo owner sent its own
  `revoke` transaction and its key had no tQDAY. The owner now signs an EIP-712 `Revoke` and the relayer submits
  `MandateBook.revokeWithSig`, so revoking costs the owner nothing (ADR 0043). The relayer allowlist grows from five
  calls to six; the SDK gains `signRevoke` and `client.revokeWithSig`. No contract changed.
- The slide deck (`docs/deck.pdf`, `deck/index.html`) was exported with no background, light ink on white. The
  generator could not resolve the app's light/dark colour switch; the deck now takes the light theme's base tokens
  directly, and a test fails when a deck colour is not concrete or ink is below 4.5:1 (ADR 0047).

## [1.0.0] - 2026-12-06

The build entered in Aevum Builder Challenge #1, tagged when features were frozen. The contracts at the addresses
in `config/cagar.json` for Aevum testnet (chain 44005) are the ones this release runs against. Every workspace package
and the MCP server report `1.0.0` (ADR 0042).

### Look and home page

- Type, color and spacing come from one generated token file (`web/src/app/token.css`, ADR 0038) with a light and a
  dark theme; a toggle beside EN/BM keeps the choice in a cookie, and with no choice the page follows the system.
  Figtree and Geist Mono are served from this site instead of a font host.
- The home page opens on the product itself: a real hold receipt in a browser frame and the guest checkout in a phone
  frame, captured from the running site in both themes, followed by the problem, the three steps, live counts, what
  it runs on, questions and the demo (ADR 0039).
- The share card is the home page's first screen in small, built from the same tokens and captures, and `robots.txt`
  names the link-preview crawlers from `web.previewBots` (ADR 0040).

### Deploy

- The container's healthcheck runs every 120 s instead of 30 s, every 2 s while the container starts, and uses Node's
  `http.get` instead of `fetch` (ADR 0041).
- `deploy/deploy.sh` waits at most 60 s (`HEALTH_WAIT_S`) for the new container to be healthy and rolls back at once
  if it is not; `--rollback` also restores the previous commit's `compose.yaml`; each run is logged to
  `state/deploy/HISTORY.log`.
- Deployed to the live site: healthy 4 s after start, healthcheck CPU 1.75 → 0.52 CPU-seconds per 300 s (ADR 0041).

### Accessibility

- Every screen, in English and Malay, on Chromium 1440, WebKit iPhone 13 and Chromium 320, is audited by axe-core
  against WCAG 2.1 A and AA in the browser suite (ADR 0037).
- The language buttons are named by their visible text ("EN", "BM"), with the full language name as the description,
  so speech input can reach them (WCAG 2.5.3).

### Security headers

- Every page and API answer carries a `Content-Security-Policy` with `frame-ancestors 'none'`, `X-Frame-Options: DENY`
  and a `Permissions-Policy`, set by the app from `web.securityHeaders` in `config/cagar.json`, so no other site can
  frame the checkout or the host board. `X-Powered-By` is no longer sent. The deploy check fails without them (ADR 0033).
- Pages also carry `script-src 'self' 'nonce-…' 'strict-dynamic'` with a fresh nonce per request, set by `web/src/proxy.ts`
  from `web.scriptPolicy`; Next puts the nonce on its own inline scripts, so an injected inline script does not run.
  The deploy check fails without it (ADR 0034).
- Pages also carry `connect-src 'self'` plus the RPC origins of the networks the build offers (`web.connectPolicy`), so
  a page can send data only to this server and the chain's RPC. The deploy check fails without it (ADR 0035).

### Slide deck

- The deck is generated from `deck/kandungan.json`: one self-contained `deck/index.html`, `docs/deck.pdf`,
  `deck/meta.json` and `deck/JANA.json` (PDF and source hashes), in the web app's colours and fonts. The deck test
  fails when the generated files no longer match the source (ADR 0030).

### Link previews

- Tab icon (`/favicon.ico`, `icon.png`), a 1200 × 630 share card, and `og:*` / `twitter:*` tags with an absolute
  image URL taken from the request; images made by `brand/jana-aset.py` (ADR 0028).

### Demo film

- `demo/video/`: source of the 79 s narrated demo film (engine method v2, ADR 0027): nine narration lines, scene and
  camera timings, captures of the live site on Aevum testnet, credited music. `tools/video-shots.mjs` captures the
  real states (guest hold, itemized capture, release, receipt, agent refused); `scripts/lib/film.test.ts` keeps its
  numbers and transaction hash in step with `docs/TEST-RESULTS.md`.

### Contracts

- Deployed to QDay Aevum testnet (chain 44005), 2026-11-23: MerchantRegistry
  `0xAA3447fD2deaB2E8c65D17Ab0cd1dA698E0B35ad`, HoldVault `0x90ea9dFc26C0c2b01D88700A3EA2B309b8623c4a`, MandateBook
  `0x188ffAF24A6caE0d935b496DF1C98b18E574cbe2`, three demo merchants registered; addresses pinned in
  `config/cagar.json`, Foundry's record committed, cycle (a) passed on chain (ADR 0023).
- `MerchantRegistry`: merchants with a display name, payout address, capture key and quote signer; the owner registers
  and switches merchants on or off and never holds funds (ADR 0003).
- `HoldVault`: guest holds opened with an EIP-3009 `ReceiveWithAuthorization` bound to the hold's terms, itemised partial
  captures, merchant release, and expiry release by anyone (ADR 0003).
- `MandateBook` and `HoldVault.authorizeByAgent`: owner-signed mandates (agent, merchant list, per-hold, exposure and
  length caps, expiry), permit + register in one call, revoke and revoke by signature; agent holds need a merchant-signed
  quote and an agent-signed request (ADR 0004).
- Fuzz, invariant and real-tUSD8 fork tests; the gate checks core line coverage and a gas snapshot (ADR 0005).
- Config-driven deploy of the three contracts and three demo merchants (ADR 0006).

### Server and SDK

- Gasless relayer with an allowlist of five calls, simulate-then-send, idempotency, per-IP, per-payer and daily limits,
  and Cloudflare-aware client IPs (ADR 0008).
- Polling indexer and expiry keeper inside the app process (ADR 0009).
- `@cagar/sdk` and the merchant booking API that answers 402 with a hold quote (ADR 0010).
- Booking agent with four tools, a mandate guard named after the contract errors, stored runs and replay (ADR 0015).
- Prompt-injection drill: six variants, guard on and off, scored from the vault (ADR 0017).
- Agent cycles (c) and (d) (`server/src/agent-cycles.ts`): mandate → agent hold → capture → release, and a hold
  request outside the mandate mined on purpose so its `MerchantNotAllowed` revert has a transaction hash; the drill
  and the agent runs also work on Aevum testnet (`--network aevum`, `--modes`), releasing their holds after each run
  (ADR 0025).
- `@cagar/mcp`: a stdio MCP server with `place_hold`, `hold_status` and `mandate_info` (ADR 0018).
- `scripts/recycle.ts`: return demo merchants' captures to the demo guest when it runs low (ADR 0020).

### Web

- English and Malay text from `locales/`, the judge path on `/`, `/docs`, and an RPC status banner (ADR 0011).
- Guest checkout `/stay/<listing>` and receipt `/r/<holdId>` with the itemised capture check in the browser (ADR 0012).
- Host board `/host` and activity feed `/activity` (ADR 0013).
- "Under the hood" on `/`: the network's three contract addresses with explorer links, the SDK and the docs (ADR 0032).
- Agent console `/agent`: mandate card, preset tasks, the compromised-model switch and the transcript (ADR 0016).
- Browser suite on Chromium 1440, WebKit iPhone 13 and Chromium 320 in both languages (ADR 0014).
- Live site on Aevum testnet: one container with the relayer, indexer and keeper, its own production image, a proxy
  route with `X-Robots-Tag` and `no-transform`, `deploy/deploy.sh` with public checks and rollback, and an uptime
  monitor that also forwards keeper alerts (ADR 0024).
- Fixed: pages on the live site said the contracts were not deployed, because the lookup worked out a local folder
  (which the bundled app cannot resolve) before it read the pinned addresses.
- Failure states: the banner also says when the app's API can't be reached; the wallet checkout shows a failed
  balance read (with Try again) and a refused network switch in the page's language (ADR 0022).

### Tooling and docs

- Slide deck (`deck/index.html`, ten slides labelled with the five judging criteria) with its numbers from the Aevum
  testnet runs and images from the live site, exported to `docs/deck.pdf`; `scripts/lib/deck.test.ts` fails on a
  number that is not in the measured sources or a PDF whose page count differs from the slides (ADR 0021).
  `tools/readme-shots.mjs --page` captures read-only pages.
- README "On Aevum testnet": the pinned contract addresses and the transactions of cycles (a)–(d) linked to the
  explorer, the live site URL, and checkout and receipt screenshots taken from the live site by
  `tools/readme-shots.mjs`; `scripts/lib/readme-aevum.test.ts` fails when a linked address is not the pinned one or a
  linked transaction is not in the test results.
- PRD H1–H7 measured and summarised in `docs/TEST-RESULTS.md`: `scripts/gas-aevum.ts` (gas per function from the
  contracts' logs on Aevum), `scripts/measure-live.ts` (10 relayed holds on the live site: time until shown, keeper
  release after expiry) and `tools/judge-path.mjs` (clicks to the receipt in a real browser) (ADR 0026).
- Started from Aevum Starter Kit `e87bcff` (MIT) with a test gate on Depot CI (ADR 0001).
- Fresh testnet wallets per role; secrets only in `.env` and an encrypted deployer keystore (ADR 0002).
- Full-history secret scan in the gate; only checksummed public addresses pass (ADR 0007).
- `demo/run.sh`: one Docker command runs a local Aevum fork, deploys and serves the app (ADR 0019).
- `docs/SECURITY.md`: threat model for a compromised agent, a malicious listed merchant, stolen operator keys and abuse of
  the hosted demo.
- README for judges and builders: what Cagar does, the one-command demo, prior art, where it uses Aevum (with line
  links), an SDK example, measured results, limitations and a short Malay section.
- `docs/ARCHITECTURE.md` (parts and both flows as diagrams), `docs/API.md` (every HTTP route), `SECURITY.md`
  (private vulnerability reporting), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, issue and pull request templates,
  Dependabot (monthly, grouped, minor and patch only), and a logo in `brand/`.
- A unit test fails when a link in the README or docs no longer resolves, or a line link no longer lands on the code
  it names.
- `docs/ARCHITECTURE.md` "When something fails": what a visitor sees and what the system does for each failure, with a
  unit test that fails when a failure code, banner or config key is missing from the table or no longer exists.

[Unreleased]: https://github.com/aimanmalib/cagar/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/aimanmalib/cagar/releases/tag/v1.0.1
[1.0.0]: https://github.com/aimanmalib/cagar/releases/tag/v1.0.0
