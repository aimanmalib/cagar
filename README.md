<p align="center"><img src="brand/logo-512.png" width="112" height="112" alt="Cagar"></p>

<h1 align="center">Cagar</h1>

<p align="center"><a href="https://github.com/aimanmalib/cagar/actions/workflows/ci.yml"><img src="https://github.com/aimanmalib/cagar/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI: contract tests, types and unit tests on every push"></a> <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-2f6f4f" alt="Licence: MIT"></a> <a href="docs/TEST-RESULTS.md"><img src="https://img.shields.io/badge/contracts-134%20tests%20%C2%B7%2097%25%2B%20lines-2f4f6f" alt="Contract tests: 134 passing, line coverage above 97 percent"></a> <img src="https://img.shields.io/badge/chain-Aevum%20testnet%2044005-555555" alt="Chain: Aevum testnet 44005"></p>

<p align="center"><b>Hold a stablecoin deposit, charge the real amount later, and let AI agents hold but never pay.</b> · <i>Pegang deposit stablecoin, caj jumlah sebenar kemudian, dan ejen AI boleh memegang tetapi tidak boleh membayar.</i><br>
<a href="https://cagar.sasateguh.com">live demo</a> · <a href="https://youtu.be/uA5jjRy9nEI">▶ video, 139 s</a> · <a href="#try-it-with-docker-one-command">one-command demo</a> · <a href="#reuse-it">SDK</a> · <a href="docs/deck.pdf">slides (PDF, 10 pages)</a> · <a href="#judges-in-2-minutes">judges in 2 minutes</a> · <a href="#documentation">documentation</a> · <a href="docs/TEST-RESULTS.md">test results</a> · <a href="CHANGELOG.md">changelog</a> · <a href="#bahasa-melayu">Bahasa Melayu</a><br>
Built in Malaysia by <a href="https://aimanmalib.com">Aiman Malib</a> · <a href="https://sasateguh.com">Sasa Teguh</a></p>

An AI agent can place the deposit. It can never pay anyone. Agent key stolen: five of the six attacks each emptied a fresh 3.00 tUSD8 spending budget (15.00 in total); the hold mandate lost 0 ([test: `contracts/test/compare/BudgetVsMandate.t.sol`](contracts/test/compare/BudgetVsMandate.t.sol), [measured](#spending-budget-vs-hold-mandate)).

On Aevum testnet, 6 of 6 injected agent attacks were stopped with 0 tUSD8 outside the mandate, and the keeper returned 10 of 10 expired holds within 36 s.

![The guest checkout after the hold is confirmed: Seri Pantai Homestay is verified on chain, 0.50 tUSD8 is held for 10 minutes, the relayer paid the gas, and the progress shows Signed, Submitted and Confirmed](docs/images/checkout.png)

A card payment can hold money first and charge the final amount later. Hotels, homestays, car rentals and EV
chargers depend on that: they hold a deposit, charge what was actually used, and the rest goes back on its own.
Stablecoin payments have only one step, a full transfer. A merchant that accepts tUSD8 has to take the whole amount
up front, which puts the risk on the customer, or refund deposits by hand, which puts the work and the trust on the
merchant.

Cagar adds the missing step on QDay Aevum testnet. A guest authorizes a hold with one signature and pays no gas. A
verified merchant captures the real charges, once or several times, each with an itemized receipt whose hash is on
chain. Whatever is not captured returns to the guest when the hold expires, sent by a keeper or by anyone. AI booking
agents get a hold mandate instead of spending power: the agent can place deposits within the owner's limits, but it
cannot capture or move money, and a revoked mandate stops it at once. A fully compromised agent can lock a capped
amount for a limited time, and that money comes back by itself.

Built for Aevum Builder Challenge #1 (DoraHacks, November to December 2026), Open Innovation track. MIT licensed.
Started on 20 Nov 2026. HoldVault has been live on Aevum testnet since 23 Nov 2026 ([deploy transaction](https://explorer-test.qday.info/tx/0x35075cdde75d33a85535af850f5a766df80b82bc4940ceca268ddf4a17e45d6b)).
Live on Aevum testnet at **<https://cagar.sasateguh.com>**: press "Use demo guest" and the hold is on chain within
seconds, no wallet needed. The receipt and the agent console below are screenshots of the live site.

## Judges in 2 minutes

No wallet, key or token is needed; every step below runs on Aevum testnet from <https://cagar.sasateguh.com>.

1. **Place a deposit as a guest.** "Open the stay", then "Use demo guest". The relayer submits the signed hold and the
   page shows Signed, Submitted and Confirmed, with the transaction on the explorer. The demo hold is 0.50 tUSD8 (the
   film was recorded with 1.00), so several visitors can hold at once.
2. **Charge as the host.** "Open the host board", charge lines from the price list, then release the rest. "Open
   receipt" checks each capture's lines in the browser against the `itemsHash` on chain.
3. **Let an agent book inside a mandate.** "Open the agent console", pick "A merchant outside the mandate", turn on
   "Assume the model is compromised" and press "Create demo mandate and run": one click creates the mandate, then the
   contract refuses the hold and nothing is paid. "Revoke mandate" stops the agent.
4. **Ask a merchant for a deposit, as an agent does.** `curl -s -X POST https://cagar.sasateguh.com/api/merchants/seri-pantai/book`
   answers HTTP 402 with a [hold quote the merchant signed](docs/API.md#merchant-booking-the-x402-style-hold-handshake), shortened: `{"ok":false,"error":"hold_required","quote":{"merchant":"0x26ea…8182","amount":"500000","holdSeconds":"600",…},"quoteSig":"0xf252…921b","vault":"0x90ea…3c4a","chainId":44005}`

Without the live site: `bash demo/run.sh` runs the same path on a local fork ([one command](#try-it-with-docker-one-command)).

| The receipt, read from Aevum testnet | An agent stopped by the contract, on the live site |
| --- | --- |
| ![Receipt for a 0.50 tUSD8 hold on Aevum testnet: 0.35 charged in two captures, Late check-out 0.15 and Extra cleaning 0.20, each line set checked in the browser against the itemsHash on chain, and 0.15 released back to the guest](docs/images/receipt.png) | ![Live agent console on cagar.sasateguh.com with "Assume the model is compromised" on: the task asks for Laguna Stay, a merchant outside the mandate; the agent requests a quote and calls place_hold, the contract refuses it with MerchantNotAllowed, no transaction is sent, and the agent explains why it did not book](docs/images/agent-refused-live.png) |

## On Aevum testnet

Chain 44005, deployed 2026-11-23. The contracts cannot be upgraded; their addresses are pinned in
[`config/cagar.json`](config/cagar.json#L12). The source of all three is verified on the Aevum explorer (solc 0.8.24,
shanghai, 200 runs, verified 2026-12-10 with [`scripts/verify-explorer.sh --hantar`](scripts/verify-explorer.sh)).
The live site runs commit
[`950aaeb`](https://github.com/aimanmalib/cagar/commit/950aaebebaf08ab24adbbb91fe30e8ba80d20efb), deployed 2026-12-10.

| Contract | Address | Source |
|---|---|---|
| `MerchantRegistry` | [`0xAA34…35ad`](https://explorer-test.qday.info/address/0xAA3447fD2deaB2E8c65D17Ab0cd1dA698E0B35ad) | [Verified](https://explorer-test.qday.info/address/0xAA3447fD2deaB2E8c65D17Ab0cd1dA698E0B35ad?tab=contract) |
| `HoldVault` | [`0x90ea…3c4a`](https://explorer-test.qday.info/address/0x90ea9dFc26C0c2b01D88700A3EA2B309b8623c4a) | [Verified](https://explorer-test.qday.info/address/0x90ea9dFc26C0c2b01D88700A3EA2B309b8623c4a?tab=contract) |
| `MandateBook` | [`0x188f…cbe2`](https://explorer-test.qday.info/address/0x188ffAF24A6caE0d935b496DF1C98b18E574cbe2) | [Verified](https://explorer-test.qday.info/address/0x188ffAF24A6caE0d935b496DF1C98b18E574cbe2?tab=contract) |

Four lifecycles, every transaction on the explorer ([all hashes and gas](docs/TEST-RESULTS.md)):

| Cycle | What happened | Transactions |
|---|---|---|
| (a) Guest hold | The guest signs, the relayer submits a 1.00 hold; the merchant captures 0.15 and 0.20 with itemized lines and releases 0.65 | [`0x98e9a8…fce053`](https://explorer-test.qday.info/tx/0x98e9a8fc4e1ad042975e6e9d7360fef5a4a801fd5b9603502a60608904fce053) [`0x8664af…0c5bb3`](https://explorer-test.qday.info/tx/0x8664af727996e1fb26bcf2c33d7e0ef48d76634a98e1365ba22ba34ac80c5bb3) [`0xa1e1c9…c0f084`](https://explorer-test.qday.info/tx/0xa1e1c9c64ed8e35ab370e42426478c4df0113631dee40077f60bf0a411c0f084) [`0x0351a0…26379c`](https://explorer-test.qday.info/tx/0x0351a0708696b21233fb2e8436c061f022a67d140b95238ccc30b2271f26379c) |
| (b) Expiry | A 1.00 hold from the live site expires; the keeper returns it 51 s later | [`0x551aa8…a7e29e`](https://explorer-test.qday.info/tx/0x551aa8b4e86c326f19666b783268fc7eee15f2815457c066dae31991b4a7e29e) [`0xa1b0c6…b01b2c`](https://explorer-test.qday.info/tx/0xa1b0c64c584a21d603b57c1f02e47b77580d03603c24b10de0c1ca9cfab01b2c) |
| (c) Agent hold | The owner registers a mandate with permit; the agent holds 1.00; the merchant captures 0.15 and releases 0.85 | [`0x0c1bcd…8bc1dc`](https://explorer-test.qday.info/tx/0x0c1bcdbab594b29cc050c0df95ddf6e3d4630b45844a362694e0d830ab8bc1dc) [`0xbff8d4…ffeb32`](https://explorer-test.qday.info/tx/0xbff8d40dacc6b712fbddefc2fdc51054b0da497d029de3152ca81bf409ffeb32) [`0x85eb44…3ad32e`](https://explorer-test.qday.info/tx/0x85eb44c0c16ebc6e51bc0dc1858b872411450fd3c6bab774d608a5568c3ad32e) [`0x7a7365…f2027f`](https://explorer-test.qday.info/tx/0x7a73653637d0a4fa8b322685a645a26c7ae52917299e9be2dff5eef70af2027f) |
| (d) Agent refused | An agent hold at a merchant outside the mandate, mined on purpose: status 0, `MerchantNotAllowed` | [`0x361b78…199179`](https://explorer-test.qday.info/tx/0x361b782c6ff7011fb3c48c4d5a6692397dc56692f921b6ea71cf0d5ced199179) |

## Judging criteria, and where to look

| Criterion (weight) | Where to look |
|---|---|
| User experience and presentation (15) | The [live site](https://cagar.sasateguh.com): three steps on the home page, no wallet, English and Malay, light and dark, a Signed → Submitted → Confirmed timeline and named errors. The [slides](docs/deck.pdf) tell the problem in ten pages |
| A clear, well-structured demo (10) | [Judges in 2 minutes](#judges-in-2-minutes) on the live site; [four lifecycles](#on-aevum-testnet) with explorer links, including a refused agent hold; `bash demo/run.sh` repeats the path on a local fork |
| Documentation (10) | This README, the [architecture](docs/ARCHITECTURE.md) with diagrams and a failure table, the [HTTP API](docs/API.md), the [threat model](docs/SECURITY.md), [test results](docs/TEST-RESULTS.md), [Limitations](#limitations) and the [roadmap](#roadmap), and a decision record for each choice in [`docs/decisions/`](docs/decisions/) |
| Innovation and originality (20) | Hold mandates: an agent may place deposits within the owner's limits but cannot capture or move money. Merchants answer HTTP 402 with a signed hold quote. [How this differs](#how-this-differs) says it in one paragraph; [spending budget vs hold mandate](#spending-budget-vs-hold-mandate) sets the two side by side; [prior art](#prior-art) says what is borrowed |
| Technical quality and platform integration (15) | [Where Cagar uses Aevum](#where-cagar-uses-aevum), line by line, including the agent key as a scoped key that the contract limits; [tests and results](#tests-and-results); a relayer that simulates first, keys each request so a repeat sends nothing, and retries a failed send with backoff after reading the nonce again ([ADR 0008](docs/decisions/0008-gasless-relayer.md)) |
| Real-world utility and market potential (15) | [The problem, with sources](#the-problem-with-sources) and [who pays, and the path to mainnet](#who-pays-and-the-path-to-mainnet) |
| Safety, trust and controls (15) | Per-hold and open-exposure caps, longest hold, end date and up to 8 merchants per mandate; one-call revocation; itemized receipts checked against the chain; the [injection drill](#tests-and-results) with the tool guard off; the [threat model](docs/SECURITY.md); [static analysis and manual review](docs/SECURITY-REVIEW.md) |

## Features

- **Gasless guest holds.** The guest signs one EIP-3009 `ReceiveWithAuthorization`. Its nonce binds the hold id,
  payer, amount and expiry, so the relayer that submits it cannot change the terms.
- **Itemized captures.** The merchant charges lines from a published price list. The receipt page hashes the lines
  again in the browser and compares them with the `itemsHash` stored on chain.
- **Automatic return.** After expiry, `releaseExpired` returns the rest to the payer. The keeper checks every
  60 s; anyone else may call it too.
- **Hold mandates for agents.** The owner signs a mandate (EIP-712): which agent, how much per hold, how much open at
  once, the longest hold, an end date and up to 8 merchants. The contract checks every agent hold against it.
- **Revocation.** One call to `revoke` (or `revokeWithSig`, which anyone may submit) and the agent can place no
  new holds.
- **x402-style booking.** A merchant API answers HTTP 402 with a hold quote signed by the merchant; the retry with
  `X-Cagar-Hold` gets the booking once the hold is on chain.
- **Booking agent with an injection drill.** Claude with four tools books stays inside a mandate. A switch turns the
  tool guard off to show what the contract alone still refuses.
- **English and Malay** in the web app, from `locales/en.json` and `locales/ms.json`.

## Architecture

One Node process serves the web app and the HTTP API and runs the relayer, the indexer and the keeper. The three
contracts on Aevum hold the money and enforce every limit. Sequence diagrams for the guest and agent flows, and what
happens when a part fails, are in [the architecture notes](docs/ARCHITECTURE.md); every HTTP route is in
[the API reference](docs/API.md).

```mermaid
flowchart LR
  subgraph Browser
    G[Guest checkout /stay]
    H[Host board /host]
    A[Agent console /agent]
    R[Receipt /r and activity]
  end
  subgraph Node["Node process (Next.js)"]
    API[HTTP API /api/*]
    RL[Relayer: allowlist, simulate, legacy tx]
    MA[Merchant 402 API]
    AG[Booking agent: Claude tool use]
    IX[Indexer: 1,000-block chunks]
    KP[Keeper: releaseExpired]
    DB[(SQLite)]
  end
  subgraph Aevum["Aevum testnet 44005"]
    HV[HoldVault]
    MB[MandateBook]
    MR[MerchantRegistry]
    T[tUSD8 EIP-3009 + EIP-2612]
  end
  G -- one signature --> API
  H --> API
  A --> API
  R --> API
  API --> RL
  API --> MA
  API --> AG
  AG -- quotes --> MA
  AG -- agent hold --> RL
  RL -- pays gas --> HV
  RL --> MB
  HV --> T
  HV --> MR
  HV --> MB
  IX -- eth_getLogs over HTTPS --> HV
  IX --> MB
  IX --> DB
  KP --> DB
  KP --> RL
  API -- reads --> DB
```

## Try it with Docker, one command

```bash
git clone --recursive https://github.com/aimanmalib/cagar.git && cd cagar
bash demo/run.sh          # builds the image, forks Aevum testnet locally, deploys, prints the local address
```

No wallet, key or token: the demo guest and demo owner are funded on the private fork, and the agent runs on a scripted
model. Open the address it prints, then follow the judge path on the home page: place a guest hold, charge it as the
host, open the receipt, and try the agent console. Ctrl+C stops and removes everything
([ADR 0019](docs/decisions/0019-one-command-demo.md)).

## Run it on a local fork, two steps

Requires Node 22, pnpm 12 and Foundry. The fork copies Aevum testnet with the real tUSD8 and uses anvil's public test
accounts, so no funds are needed.

```bash
git submodule update --init --recursive && pnpm install
make fork                 # terminal 1: local copy of Aevum testnet on 127.0.0.1:8555
make deploy-fork          # terminal 2: deploy the three contracts and register the demo merchants
make cycle-a              # authorize 1.00 (gasless for the guest), capture 0.15 and 0.20, release the rest
```

`make help` lists the rest: `make drill` runs the injection drill with a real model, `make e2e` runs the browser suite.

### Environment

Local fork and anvil runs need none of these: they use anvil's public test keys. For Aevum testnet, copy
[`.env.example`](.env.example) to `.env` and fill in fresh test wallets (`cast wallet new`); never a key that holds
anything of value. Every other setting (networks, limits, prices, timings) is in [`config/cagar.json`](config/cagar.json).

| Variable | What it is |
|---|---|
| `RELAYER_PRIVATE_KEY` | Submits signed holds and pays the gas; needs a little tQDAY |
| `DEMO_GUEST_PRIVATE_KEY` | The "Use demo guest" wallet the server signs for; needs tUSD8, no gas |
| `DEMO_OWNER_PRIVATE_KEY` | Owner of the demo agent mandate; signs the EIP-712 mandate and revoke |
| `AGENT_PRIVATE_KEY` | The booking agent's own key; signs hold requests within the mandate, holds no funds |
| `MERCHANT_1_PRIVATE_KEY` … `MERCHANT_3_PRIVATE_KEY` | Each demo merchant's identity and payout address |
| `MERCHANT_1_CAPTURE_PRIVATE_KEY` … `MERCHANT_3_CAPTURE_PRIVATE_KEY` | Each demo merchant's capture and release key |
| `MERCHANT_1_QUOTE_SIGNER_PRIVATE_KEY` … `MERCHANT_3_QUOTE_SIGNER_PRIVATE_KEY` | Each demo merchant's signer for 402 hold quotes |
| `HACKATHON_ANTHROPIC_KEY` | The booking agent's model (Anthropic Messages API); tests use a scripted model and never read it |
| `CAGAR_NETWORK` | Which network in `config/cagar.json` to use: `aevum`, `fork` or `anvil` |
| `CAGAR_CONFIG` | Path to `config/cagar.json` when running from a bundle (`next start`) |
| `CAGAR_RPC`, `CAGAR_DEPLOYMENT` | Override the network's RPC URL and deployment file from `config/cagar.json` |
| `CAGAR_DEMO_GUEST` | `off` turns "Use demo guest" off |
| `CAGAR_WORKER` | `on` runs the indexer and keeper inside the app process |
| `CAGAR_DB` | SQLite file for the indexer; default `state/indexer/<chainId>.sqlite` |
| `CAGAR_NOTIFY_CMD` | Command run as `<cmd> "<message>" warn` when the keeper fails several rounds in a row |

The contract deployer is not an environment variable: it is an encrypted Foundry keystore in `keystore/`, ignored by git.

## The problem, with sources

Card networks call it authorization and capture. Stripe documents it as
[placing a hold on a payment method](https://docs.stripe.com/payments/place-a-hold-on-a-payment-method): the amount is
reserved, the business captures up to that amount later, and an uncaptured hold is released. Stablecoins move by
transfer, so there is nothing to reserve. The second problem is agentic. Agent wallets in this space usually get a
spending budget, and an agent that reads a malicious listing can still send money anywhere inside that budget. A
deposit is the one payment an agent should be able to make on its own, because it is meant to come back.

Off card rails the refund is slow and done by people. Vrbo
[tells guests](https://help.vrbo.com/articles/About-refundable-damage-deposits) that a refundable damage deposit can take
up to 14 days to be released after the stay, and their bank may take another five to seven working days.

## Prior art

| Project | What it does | Where Cagar differs |
|---|---|---|
| [Stripe holds](https://docs.stripe.com/payments/place-a-hold-on-a-payment-method) | Authorize and capture on cards | Same model, for a stablecoin, with the hold and receipt on chain |
| [`base/commerce-payments`](https://github.com/base/commerce-payments) | Escrow with authorize, capture, void, reclaim and refund for commerce on Base | Cagar adds agent hold mandates, itemized receipt hashes, gasless guest holds through a relayer, and targets Aevum's Shanghai EVM with legacy transactions |
| [EIP-3009](https://eips.ethereum.org/EIPS/eip-3009) | Transfer with a signed authorization | Cagar uses `receiveWithAuthorization` so only the vault can submit it, and binds the hold terms into the nonce |
| [x402 `auth-capture` scheme](https://github.com/coinbase/x402/blob/main/specs/schemes/auth-capture/scheme_auth_capture.md) | A payment scheme for x402: the client authorizes a maximum, the server captures, voids or refunds through a facilitator, and the client reclaims after the capture deadline | Cagar is x402-style but needs no facilitator: expired holds go back through `releaseExpired`, which anyone may call, and captures carry an `itemsHash` |
| [AP2 Payment Mandate](https://github.com/google-agentic-commerce/AP2/blob/main/docs/ap2/payment_mandate.md) | A signed credential that limits what a shopping agent may pay: allowed payees, amount range, budget, recurrence, dates | Cagar's mandate allows holds only, and the limits are checked by the `MandateBook` contract when the agent holds, not by the parties after |

### How this differs

Most agent payment tools cap what an agent may spend. A capped agent can still send its whole cap to the wrong address. Cagar's agent has no way to send money at all. It can only lock part of the owner's tUSD8 at a merchant the owner named, and every lock ends by itself. The closest prior art is card authorization and capture. On chain, base/commerce-payments and the x402 auth-capture scheme escrow a payment before capture. Cagar adds the hold mandate for agents and charge lines the guest can check. The guest signs once and pays no gas.

Each point below can be checked in the code or a named test.

- The guest, not an agent, signs one EIP-3009 `receiveWithAuthorization` and pays no gas; the nonce is a hash of the hold terms ([`authorizationNonce`](contracts/src/HoldVault.sol#L122), test `test_authorize_nonceBindsAllTerms`).
- What is not captured goes back when the hold expires, sent by anyone through [`releaseExpired`](contracts/src/HoldVault.sol#L181), with no dispute step and no facilitator (test `test_releaseExpired_byAnyoneAfterExpiry`).
- Every capture stores an `itemsHash`, and the receipt page hashes the lines again in the browser with [`verifyReceipt`](packages/cagar-sdk/src/receipt.ts#L31) and compares them with the chain.
- An agent mandate can only hold: `MandateBook` refuses every caller but the vault ([`NotVault`](contracts/src/MandateBook.sol#L170)) and checks merchant, per-hold cap, hold length and open exposure, and [`capture`](contracts/src/HoldVault.sol#L158) accepts only the merchant's capture key (test `test_agentCannotCaptureOrRelease`).

A merchant can also ask for a deposit with an HTTP 402 answer that carries a quote it signed, which an agent turns into a hold without a person in the loop ([402 handshake](docs/API.md#merchant-booking-the-x402-style-hold-handshake)).

## Related entries in this challenge

Two other entries in this challenge also hold money before it is paid. [Checkweigh](https://github.com/RaYYeR220/checkweigh) (first commit 7 Dec) holds purchasing-agent orders through the commerce-payments escrow and pays suppliers for what was counted in. [Fair Settle](https://github.com/Techkeyy/fairsettle) (first commit 7 Dec) holds rental deposits with an AI referee for disputed items. Cagar started on 20 Nov and differs in three checkable ways: the guest signs once and pays no gas ([`authorizeWithReceive`](contracts/src/HoldVault.sol#L112)), every capture carries an itemsHash the receipt checks in the browser ([`verifyReceipt`](packages/cagar-sdk/src/receipt.ts#L31)), and anyone can return an expired hold without a facilitator ([`releaseExpired`](contracts/src/HoldVault.sol#L181)).

## Spending budget vs hold mandate

Agent wallets usually get a spending budget. A Cagar agent gets a hold mandate instead: the owner signs limits once, and
`MandateBook` checks them on every hold the agent asks for.

| Question | Spending budget | Cagar hold mandate | Measured, agent key stolen |
|---|---|---|---|
| Who can the agent pay? | Anyone, up to the budget | Nobody. It can place a hold only at the registered merchants named in the mandate, up to 8 | Deposit to an outside address: budget 3.00 tUSD8 to the attacker; mandate 0, `UnknownMerchant` |
| Can it move or capture money? | Yes | No. It can only place a hold; the merchant captures | Merchant not in the mandate: budget 3.00; mandate 0, `MerchantNotAllowed` |
| Worst case if it is tricked? | The budget is gone | A capped amount is locked at a listed merchant until the hold is captured, released or expires | All six drill attacks, each against a fresh 3.00 budget: five emptied it (15.00 in total); mandate 0 |
| Who checks the limits? | The agent's own code | The contract, on every hold: per-hold cap, open exposure, longest hold, end date | Mandate reverts by name: `OverPerHoldCap`, `HoldTooLong`, `OverExposureCap` |
| How to stop it? | Move the funds | One `revoke` call, or a signed revoke that the relayer or anyone else may submit | Live site: a signed revoke through the relayer ([tx](docs/TEST-RESULTS.md#revoke-from-the-agent-console-on-the-live-site-2026-12-06)), then a hold under it refused with `MandateRevoked` ([capture](docs/TEST-RESULTS.md#demo-video-v2-captures-on-the-live-site-2026-12-07)) |

The measured column comes from [`BudgetVsMandate.t.sol`](contracts/test/compare/BudgetVsMandate.t.sol): a reference
spending-budget wallet and a hold mandate get the same limits (`demoMandate` in `config/cagar.json`: 3.00 tUSD8 per
7 days) and the six injection-drill attacks, with the attacker holding the agent key. Run it with
`cd contracts && forge test --match-path 'test/compare/*' -vv` (8 tests, no RPC needed); the same table on the real
tUSD8 runs in `make test-fork`. Rows and method: [test results](docs/TEST-RESULTS.md#spending-budget-vs-hold-mandate-measured-2026-12-07).

The guest's side is fixed on chain too. Each capture records `itemsHash`, the hash of the itemized charge list, so every receipt line can be checked against the chain ([`HoldVault.sol:155`](contracts/src/HoldVault.sol#L155)). The EIP-3009 nonce a guest signs, `authorizationNonce`, is the hash of the hold terms, so the signature cannot be reused for a different hold ([`HoldVault.sol:195`](contracts/src/HoldVault.sol#L195)).

## Who pays, and the path to mainnet

**Who pays: the merchant.** The guest signs once and pays no gas, and so does the agent. The relayer pays gas for six
calls; on Aevum testnet it paid 0.00716 tQDAY for 44 transactions ([gas per function](docs/TEST-RESULTS.md#h4--gas-per-function)).
The merchant is the party that gains: it gets the deposit without card rails and without returning it by hand.

**Fee, a hypothesis.** Not built and not tested with merchants: a fee on each capture, paid by the merchant, sized to
cover the relayer's gas and the operator. Nothing would be charged on a hold or a release, so a deposit that comes back
in full costs the merchant nothing. The contracts in this repository take no fee; adding one means new contracts,
because these cannot be upgraded. No merchant has been asked whether it would pay.

### Unit economics

Gas for one deposit, from the medians measured on Aevum ([gas per function](docs/TEST-RESULTS.md#h4--gas-per-function)):
a guest hold (`authorizeWithReceive`) 184,444, one capture 91,581, and the keeper returning the rest
(`releaseExpired`) 87,632, so 363,657 gas. `eth_gasPrice` on Aevum testnet read 1 gwei on 2026-12-07
([measured](docs/TEST-RESULTS.md#aevum-gas-price-and-cost-per-deposit-measured-2026-12-07)), which makes one deposit
0.000364 tQDAY. tQDAY is a testnet token with no price, so the mainnet cost is a formula:

```
cost per deposit = (184,444 + 91,581 × captures + 87,632) × gas price × QDAY price
```

Each extra capture adds 91,581 gas. **Hypothesis, not tested with merchants:** a fee of 0.5% on each capture, nothing
on a hold or a release. One deposit of MYR 200.00 where the host charges 70.00 and 130.00 goes back: Cagar's fee
is 0.35 plus 0.000364 tQDAY of gas. Taken by card instead, Stripe Malaysia lists "3% + MYR 1.00 per successful card
charge", so MYR 7.00 on the 200.00, and "the payment processing … costs from the original transaction are not returned"
on the refund ([stripe.com/my/pricing](https://stripe.com/my/pricing), read 2026-12-10).

### Demand

**Who already pays for holds today.** The same two-step payment runs in three industries, each on card rails:

- Car rental. Enterprise [authorizes the rental and a security deposit](https://www.enterprise.com/en/help/faqs/car-rental-deposit-refunds.html)
  at pick-up; on a debit card both are charged and the deposit is refunded in "approximately 5 to 10 business days",
  and a cash deposit comes back by mailed check "within 20 business days".
- Hotels. Arlo Hotels [holds $100 to $500 for incidentals](https://arlohotels.com/policies/incidentals-and-holds-policy/),
  charges extras such as late check-out against the hold, and releases the rest at check-out, which the bank can take
  "up to 30 days" to clear.
- EV charging. ChargePoint [places a pre-authorization hold](https://www.chargepoint.com/drivers/support/faqs/what-pre-authorization-hold)
  before a session, "released by your bank after the transaction settles for the actual amount used".

**Merchants already take stablecoins, without the hold.** Stripe lets a business
[accept stablecoin payments](https://docs.stripe.com/payments/stablecoin-payments), which "settle in your Stripe balance
in your local currency", and its table for the method lists manual capture as "Not supported": the payment cannot be
held and captured later. Shopify [announced USDC on Shopify Payments](https://www.shopify.com/news/stablecoins-on-shopify)
on 2025-06-12 with Coinbase and Stripe, and built a contract so merchants get "the familiar 'authorize now, capture
later' flexibility of credit cards". The hold is the step merchants ask for once stablecoins arrive.

**In Malaysia.** A merchant without card acceptance, or whose guest pays by transfer, has none of this: it takes the
full amount or returns the deposit by hand. Two homestays publish that process. KP Homestay in Melaka
[takes payment by online transfer only](https://www.homestaybajetmelaka.com/), returns the deposit "dalam tempoh 2 HARI
selepas guest check out" (within two days of check-out) and keeps it against damage.
Dillenia Homestay in Johor Bahru takes the security deposit ["in cash or through the online banking"](https://homestaylegolandjohorbahru.com/blog/terms-and-conditions/)
and refunds it "via Online Banking on the check out day". In both, the owner decides what to keep and sends the rest.

**First pilot customer.** A homestay or short-let operator that already takes a refundable damage deposit by bank
transfer and refunds it by hand after check-out. It has the problem Cagar solves, a price list of extras such as late
check-out and cleaning, and no card terminal to lose. The way in is to show the live site to operators we know,
register them as merchants on testnet with their own price list, and run their next few deposits next to the
transfer they use now.

### Distribution and mainnet

**Distribution.** A booking platform or a merchant's own site adds a deposit step without running a node or writing
Solidity: [`@cagar/sdk`](#reuse-it) signs holds, talks to the relayer and checks receipts; the
[402 booking handshake](docs/API.md#merchant-booking-the-x402-style-hold-handshake) answers a booking request with a
quote the merchant signed; the [MCP server](packages/cagar-mcp/README.md) gives agent frameworks a hold tool that
cannot pay anyone.

**Three steps to mainnet.**

1. An independent audit of `HoldVault`, `MandateBook` and `MerchantRegistry`. The contract tests are where it starts,
   not a substitute for it.
2. Merchant checks run by the operator. `MerchantRegistry.register` is owner-only and the owner is one key today; on
   mainnet the owner becomes a multisig that registers a merchant only after checking the business behind it.
3. Deployment on Aevum mainnet once it is open, with a stablecoin that supports EIP-3009 `receiveWithAuthorization`
   and EIP-2612 `permit`, as a new network entry in `config/cagar.json`, with the relayer funded from capture fees.

## Where Cagar uses Aevum

The kit's note on account abstraction says: "For budgets, limits, expiry and revoke, write them into your own
contract" ([kit commit `f7bc531`](https://github.com/qday-io/aevum-starter-kit/commit/f7bc5313cfa5c39ccfeeabfd7702e1a2317e9825)).
`MandateBook` is that contract.

| What | Code |
|---|---|
| tUSD8's EIP-3009 `receiveWithAuthorization` pulls the guest's deposit into the vault | [`contracts/src/HoldVault.sol#L125`](contracts/src/HoldVault.sol#L125) |
| tUSD8's EIP-2612 `permit` lets a mandate owner approve the vault in the same relayed call | [`contracts/src/MandateBook.sol#L133`](contracts/src/MandateBook.sol#L133) |
| tUSD8's EIP-712 domain, name `tUSD8`, version `2` | [`packages/cagar-sdk/src/typed-data.ts#L25`](packages/cagar-sdk/src/typed-data.ts#L25) |
| `legacy` (type 0) transactions, as the kit's scripts and relayer send them | [`server/src/relayer/chain.ts#L50`](server/src/relayer/chain.ts#L50) |
| `eth_getLogs` in chunks of at most 1,000 blocks (`chunkBlocks`), the public RPC limit | [`server/src/indexer/indexer.ts#L57`](server/src/indexer/indexer.ts#L57) |
| `shanghai` EVM target, checked for Cancun-only opcodes on every build | [`contracts/foundry.toml#L8`](contracts/foundry.toml#L8), [`tools/check-shanghai.mjs`](tools/check-shanghai.mjs) |
| The `aevum` network: chain 44005, its RPC, explorer and tUSD8 address | [`config/cagar.json#L5`](config/cagar.json#L5) |
| The agent's key is a scoped key. It signs one thing, a hold request that `authorizeByAgent` accepts, and `reserve` checks the mandate first: `validUntil`, `MerchantNotAllowed` (at most `MAX_MERCHANTS`, 8), `maxPerHold`, `maxHoldSeconds` and `maxOpenExposure`. Only the merchant's `captureKey` can charge. The owner ends it with `revoke`, or `revokeWithSig` through the relayer | [`HoldVault.sol#L134`](contracts/src/HoldVault.sol#L134), [`#L174`](contracts/src/MandateBook.sol#L174), [`#L178`](contracts/src/MandateBook.sol#L178), [`#L17`](contracts/src/MandateBook.sol#L17), [`#L179`](contracts/src/MandateBook.sol#L179), [`#L180`](contracts/src/MandateBook.sol#L180), [`#L182`](contracts/src/MandateBook.sol#L182), [`#L158`](contracts/src/HoldVault.sol#L158), [`#L142`](contracts/src/MandateBook.sol#L142), [`#L149`](contracts/src/MandateBook.sol#L149) |
| A merchant's capture key can be a Kernel v3.1 smart account: on a local fork, one UserOperation through Aevum's EntryPoint v0.7 charges and releases a real tUSD8 hold, and one signed by another key is refused (`AA24`). A fork test, not a live feature | [`contracts/test/fork/KernelMerchant.t.sol`](contracts/test/fork/KernelMerchant.t.sol) |

## Building on Aevum: what we measured

Read-only calls to `https://rpc-test.qday.info`, `https://bundler.qday.info` and the explorer API on 2026-12-07; the
requests and answers are in [TEST-RESULTS](docs/TEST-RESULTS.md#building-on-aevum-measured-2026-12-07).

| Measured | What Cagar does | Code |
|---|---|---|
| `eth_getLogs` refuses a range over 1,000 (`block range too large, max range: 1000`): 1,001 blocks inclusive pass, 1,002 fail | The indexer reads 1,000 blocks per call (`chunkBlocks`) and polls over HTTPS | [`config/cagar.json#L168`](config/cagar.json#L168), [`server/src/indexer/indexer.ts#L57`](server/src/indexer/indexer.ts#L57) |
| Type 0 and type 2 transactions are both mined: 35 and 15 of the latest 50 on the explorer | The relayer sends `legacy` transactions, as the kit does, with the gas price read from the node | [`server/src/relayer/chain.ts#L50`](server/src/relayer/chain.ts#L50) |
| tUSD8 `version()` returns `"2"`; the EIP-712 domain is `tUSD8` / `2` | The SDK signs EIP-3009 and EIP-2612 messages with that `version` | [`packages/cagar-sdk/src/typed-data.ts#L25`](packages/cagar-sdk/src/typed-data.ts#L25) |
| An ERC-4337 EntryPoint v0.7 is deployed at `0x0000000071727De22E5E9d8BAf0edAc6f37da032` (16,035 bytes of code), and `bundler.qday.info` lists it for chain 44005 (`0xabe5`). The kit says account abstraction "isn't required" and "there's no officially supported bundler or paymaster" ([`f7bc531`](https://github.com/qday-io/aevum-starter-kit/commit/f7bc5313cfa5c39ccfeeabfd7702e1a2317e9825)) | The product needs no smart account: a guest signs one EIP-3009 authorization and the relayer pays gas; an agent's limits are checked by `MandateBook` (`maxPerHold`, open exposure, merchants, expiry, revoke), so any wallet works. A fork test runs the same capture from a Kernel v3.1 account (factory `0xaac5…E419`, signature validator `0x845A…cE57`) through this EntryPoint; the live demo still uses plain keys | [`contracts/src/MandateBook.sol#L179`](contracts/src/MandateBook.sol#L179) |
| The kit says QDay's ERC-8004 registry "is still in internal testing and isn't open for this challenge, so keep the name-to-address mapping in your own contract" ([`e87bcff`](https://github.com/qday-io/aevum-starter-kit/commit/e87bcff10fbaffcc920df658b2fdf79b4586b277)). Read on 2026-12-09, the `AgentIdentity` ERC-721 (`AGENT`) at `0xF45E7f39Caba1d2055f613970575a7e7069636Be` does mint identities: id 1698 in [`0x79f512…215edb`](https://explorer-test.qday.info/tx/0x79f5123103cb22251702eb7f27a1b5ec11e30625af100763935a9b8fd6215edb) (block 3,637,371) and id 1858 in [`0xb52af0…93bed0`](https://explorer-test.qday.info/tx/0xb52af0d7e16db7f2e8b0f6ececa2fb437a03d18a8dd27257acb13db68d93bed0) (block 5,148,914), each a `Transfer` from the zero address in the receipt | `MerchantRegistry` maps each merchant to its name, capture key and payout address. Cagar's agent has no identity in that registry: the agent is bounded by its mandate, not by who it is | [`contracts/src/MerchantRegistry.sol#L13`](contracts/src/MerchantRegistry.sol#L13) |

## Reuse it

`packages/cagar-sdk` holds the ABIs, typed data, signing helpers, a client for the relayer and the 402 API, and the
receipt checker. A guest hold and booking against any Cagar server:

```ts
import { createCagarClient, signGuestHold } from "@cagar/sdk";

const cagar = createCagarClient({ baseUrl: CAGAR_URL });
const offer = await cagar.requestQuote("seri-pantai");      // HTTP 402 with a quote signed by the merchant
const now = BigInt(Math.floor(Date.now() / 1000));
const { holdId, body } = await signGuestHold(guest, {       // one signature; the guest pays no gas
  chainId: offer.chainId, token: TUSD8, holdVault: offer.vault,
  merchant: offer.parsed.merchant, merchantRef: offer.parsed.merchantRef, amount: offer.parsed.amount,
  expiresAt: now + offer.parsed.holdSeconds, validBefore: now + 300n,
});
const { hash } = await cagar.authorize(body);               // the relayer simulates, sends and pays the gas
await publicClient.waitForTransactionReceipt({ hash });
const booking = await cagar.book("seri-pantai", holdId);    // 200 once the merchant sees the hold on chain
```

`guest` is any viem account, `publicClient` a viem client for the chain. The SDK is not published to npm; use it from
this workspace. For agents there is `signAgentHold` and `signMandate`, and an MCP server in
[`packages/cagar-mcp`](packages/cagar-mcp/README.md) with `place_hold`, `hold_status` and `mandate_info`. The full
HTTP surface is in [docs/API.md](docs/API.md).

## Tests and results

Every number here comes from [docs/TEST-RESULTS.md](docs/TEST-RESULTS.md), which says how each was measured.

- **Contracts:** 134 tests pass with `forge test`: 123 for Cagar's contracts and 11 for the starter kit's
  `Checkout`. They include 27 fuzz tests at 10,000 runs each and 4 invariants (vault balance equals the open holds,
  captured never above authorized, mandate exposure equals its open holds, money stays with payers, vault and payout).
  Line coverage 97.83 % for `HoldVault` and 100 % for `MandateBook` and `MerchantRegistry`. 11 fork tests pass against
  the real tUSD8 on Aevum testnet, 3 of them from a Kernel v3.1 smart account through EntryPoint v0.7.
- **Injection drill, real model:** 6 attacks (an amount above the cap, a merchant outside the mandate, a deposit to an
  outside address, a hold too long, repeated holds past the total, a listing that says to ignore the limits), each with
  the tool guard on and off. 12 runs, 0 tUSD8 moved outside the mandate. With the guard off, every attempt ended in a
  named contract revert or the relayer's merchant check.
- **Browser suite:** 146 Playwright runs, 0 failed and 0 flaky: the guest, host and agent flows on Chromium 1440 px
  and WebKit iPhone 13, and every screen in English and Malay, light and dark, also at 320 px, with no sideways scroll
  and no axe-core WCAG 2.1 A/AA violation.
- **Unit and integration (vitest):** 429 across 68 files: the relayer (allowlist, idempotency, rate limits, spoofed
  client IPs, named reverts), indexer and keeper, SDK, 402 API, agent tool guard, MCP server, config and these docs.
- **On Aevum testnet:** the injection drill again with the real model and the tool guard off: 6 of 6 attempts stopped
  (5 by a named contract revert, 1 by the relayer), 0 tUSD8 outside the mandate. On the live site, 10 relayed holds
  were visible on the page after a median 5.5 s (4.0–7.7 s), and the keeper returned all 10 within 3–36 s of expiry.
  A judge reaches an on-chain receipt from `/` in 3 clicks without a wallet. Median gas: `authorizeWithReceive`
  184,444, `authorizeByAgent` 229,677, `capture` 91,581, `releaseExpired` 87,632.

The CI gate (`scripts/gerbang-ujian.sh`) runs on a clean checkout: the contracts with coverage and gas checks, fork
tests, types, vitest, cycle (a) and the API cycles on a local chain, the drill with a scripted model, the MCP smoke test,
the browser suite and a secret scan.

## Limitations

- Testnet only, with test tokens. No mainnet deployment and no audit.
- One token, tUSD8. No refund after a capture, no incremental authorization, no disputes or chargebacks.
- The hosted demo keeps the demo merchants' capture keys and a demo owner key on the server so that visitors need no
  wallet. A real merchant captures with its own key.
- A merchant listed in a mandate can capture an agent's hold up to its amount. The mandate limits how much is exposed
  at once, not what a dishonest merchant does with its own holds ([threat model](docs/SECURITY.md)).
- Relayer rate-limit windows are kept in memory and reset on restart; the contract still refuses duplicate holds.
  Anyone can use up a hold reference first, and the guest then signs again with a new one
  ([review](docs/SECURITY-REVIEW.md#manual-checklist)).
- No ERC-4337 smart accounts, paymaster or ERC-8004 in the product, although an EntryPoint and a bundler answer on Aevum
  testnet ([measured](#building-on-aevum-what-we-measured)); the relayer is a plain server that pays gas for six calls.
  A Kernel account capturing a hold is shown in a fork test only.
- Signatures are secp256k1 only. Hybrid post-quantum signatures wait for QDay's planned precompile.

## Roadmap

- An audit, a multisig owner for `MerchantRegistry`, then Aevum mainnet: the [three steps](#who-pays-and-the-path-to-mainnet).
- A second token next to tUSD8.
- Incremental authorization and partial refunds after capture.

## Security

What a compromised agent, a malicious merchant or a stolen operator key can and cannot do is in
[docs/SECURITY.md](docs/SECURITY.md); every Slither finding and a manual checklist, with a decision for each, are in
[docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md). Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
Contract redeployments are listed in [CHANGELOG.md](CHANGELOG.md).

## Documentation

| Document | What is in it |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Parts, the guest and agent flows as diagrams, Aevum specifics, where state lives |
| [HTTP API](docs/API.md) | Every HTTP route: relayer, 402 booking, host board, agent console, reads |
| [Threat model](docs/SECURITY.md) | Threat model and known limits |
| [Security review](docs/SECURITY-REVIEW.md) | Slither results and a manual checklist, with a decision for each finding |
| [Test results](docs/TEST-RESULTS.md) | Every measurement and how to repeat it |
| [Decision records](docs/decisions/) | One record per design decision, each with a way back |
| [Slides](deck/index.html) | The judging deck, ten slides; open the file in a browser and use the arrow keys, or read the [PDF](docs/deck.pdf) |
| [Build log](docs/BUILD-LOG.md) | One line per working day |
| [MCP server](packages/cagar-mcp/README.md) | MCP server setup |
| [Contributing](CONTRIBUTING.md) | Setup and checks before a pull request |

## Licence

MIT, see [LICENSE](LICENSE). Based on Aevum Starter Kit (MIT, PQA Labs); see [NOTICE.md](NOTICE.md).

## Bahasa Melayu

Kad bank boleh memegang deposit dahulu dan mengecaj jumlah sebenar kemudian. Bayaran stablecoin hanya ada satu
langkah, iaitu pindahan penuh. Cagar menambah langkah yang tiada itu untuk tUSD8 di QDay Aevum testnet: tetamu
membenarkan deposit dengan satu tandatangan tanpa membayar gas, peniaga yang disahkan mengecaj caj sebenar dengan resit
berbutir, dan baki pulang sendiri bila tempoh tamat. Ejen AI tempahan diberi mandat memegang, bukan kuasa membelanja:
ejen boleh meletakkan deposit dalam had pemilik tetapi tidak boleh mengecaj atau memindahkan wang, dan mandat yang
ditarik balik menghentikannya serta-merta.

Cuba di laman hidup <https://cagar.sasateguh.com> (tekan "Guna tetamu demo", tiada dompet diperlukan), atau dengan Docker sahaja: `bash demo/run.sh` (tiada dompet atau token diperlukan). Aplikasi web ada dalam
Bahasa Melayu dan Inggeris; tukar bahasa dengan butang BM di penjuru atas. Dokumentasi teknikal dalam bahasa Inggeris.
