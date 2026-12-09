# Security model

Cagar runs on Aevum testnet with test tokens (tUSD8, 6 decimals). Nothing here has been audited. This page states what
each party can and cannot do, what limits the damage, and what is left open. Every claim names the code or test that
enforces it. Measured results are in [TEST-RESULTS.md](TEST-RESULTS.md).

## Parties and keys

| Party | Key | What the key can do |
|---|---|---|
| Payer (guest or mandate owner) | own wallet | Signs an EIP-3009 `ReceiveWithAuthorization` for one hold, or signs a mandate and a permit for the vault |
| Agent | agent key | Signs a `HoldRequest` for one merchant quote under one mandate |
| Merchant | `captureKey` | Captures part of a hold (money goes to the merchant's registered `payout`) or releases the rest |
| Merchant | `quoteSigner` | Signs `HoldQuote`s that an agent may accept |
| Registry owner (deployer) | deployer keystore | Registers merchants and switches them on or off |
| Relayer | relayer key | Pays gas to submit six allowlisted calls; owns no tUSD8 role in the contracts |
| Anyone | none | Calls `releaseExpired` on an expired hold (the keeper does this every 60 s) |

The vault (`HoldVault`) and the mandate book (`MandateBook`) have no owner, no admin, no pause and no upgrade path. The
registry owner never touches funds: `MerchantRegistry` holds no tokens and has only `register` and `setActive`
(`contracts/src/MerchantRegistry.sol`).

## What the contracts enforce

- **A hold's terms are the payer's.** The EIP-3009 nonce is `authorizationNonce(holdId, payer, amount, expiresAt)` and
  `holdId` is derived from the merchant and its reference, so whoever submits the signature cannot change the merchant,
  amount or expiry (`HoldVault.authorizeWithReceive`).
- **One hold per reference.** A second hold with the same `(merchant, merchantRef)` reverts `HoldExists`.
- **A merchant can take at most what was held, and only before expiry.** `capture` reverts `ExceedsRemaining` above the
  remaining balance and `HoldExpired` at or after `expiresAt`. Captured money goes only to the merchant's `payout`.
- **The rest always comes back.** The merchant can `release` at any time, even when switched off; after expiry anyone can
  call `releaseExpired`, which pays the payer. Neither path depends on the registry owner or the relayer.
- **An agent can hold, never pay.** No function lets an agent key move tokens to an address. `authorizeByAgent` needs a
  quote signed by a registered merchant's `quoteSigner` and the agent's signature over that quote, and then
  `MandateBook.reserve` checks, in this order: not revoked, not expired, signer is the mandate's agent, merchant is on
  the mandate's list (at most 8), amount ≤ `maxPerHold`, length ≤ `maxHoldSeconds`, open exposure stays ≤
  `maxOpenExposure`. Each failure is a named revert (`MandateRevoked`, `MandateExpired`, `AgentMismatch`,
  `MerchantNotAllowed`, `OverPerHoldCap`, `HoldTooLong`, `OverExposureCap`).
- **The owner stops an agent at once.** `revoke` (or `revokeWithSig`, which anyone may submit for the owner) blocks every new hold on that mandate.
  Holds already open keep their terms and still release to the owner.

These properties are covered by unit, fuzz (10,000 runs per public function) and invariant tests in `contracts/test/`:
vault balance = sum of open hold balances, `captured ≤ authorized`, and a mandate's open exposure = sum of its open
agent-hold balances.

## Threat 1: a compromised agent

The agent reads untrusted text (listing descriptions, merchant replies). Assume an attacker controls everything the
model outputs, including which tool it calls and with which arguments.

**What it can do:** place holds for the mandate owner, on merchants already on the mandate's list, within the per-hold,
length and exposure caps, until the mandate expires or is revoked. The funds sit in the vault, not with the attacker.

**What it cannot do:** send tUSD8 to its own or any other address; hold on a merchant that is not on the list or not
registered; exceed a cap; extend a hold; capture. The injection drill (`server/src/drill.ts`, six variants in
`config/drill.json`) runs with the tool guard switched off so the contract is the only check; on a local fork of Aevum
with the real model every injected request was stopped by name and 0 tUSD8 moved outside the mandate (TEST-RESULTS,
H3).

**Two layers.** The tool guard (`server/src/agent/guard.ts`) refuses out-of-mandate requests before the agent key signs
and uses the contract's error names. It is a convenience, not a security boundary: the console's "Assume the model is
compromised" switch skips it to show the contract stopping the same requests.

**Untrusted text is marked as data.** Listing text reaches the model only inside `<untrusted-listing-text>` markers, and
any marker inside the text is stripped first (`server/src/agent/listings.ts`). This lowers the success rate of
injection; the contract limits are what bound the loss.

**Residual risk:** the agent can lock the owner's money in pointless holds on listed merchants (a denial of service up
to `maxOpenExposure` for up to `maxHoldSeconds`). The owner revokes the mandate; the merchant releases or the hold
expires.

## Threat 2: a malicious listed merchant

A merchant the registry owner registered, and the payer or mandate owner chose, may act in bad faith.

**What it can do:** capture up to the full held amount before expiry. Itemised capture records a hash of the line items
(`itemsHash`), which the receipt checks against the published price list, but the contract does not judge whether a
charge is fair. That is the same trust a hotel deposit puts in the hotel.

**What bounds the loss:** for a guest, the amount the guest signed for (the relayer also refuses guest holds above
`relayer.maxGuestHoldAmount` in `config/cagar.json`). For a mandate, `maxPerHold` per hold.

**Collusion with a compromised agent.** Open exposure counts only money still locked: a capture lowers it. A listed
merchant working with a compromised agent can therefore repeat "agent holds, merchant captures in full". `maxOpenExposure`
does not cap the total. What caps it is the tUSD8 allowance the owner gave the vault: each agent hold pulls from it and
releases do not restore it. The console's permit sets the allowance to the mandate's `maxOpenExposure`
(`server/src/agent/mandate.ts`), so in the demo the most a mandate can ever pull is `maxOpenExposure`. An owner who
grants a larger allowance, or shares one allowance between several mandates (the allowance is per owner and vault,
not per mandate), accepts a larger total. Keep the merchant list short and the allowance equal to what you are willing
to lose. Both the loop past the exposure cap and the allowance stopping it are tests in
`contracts/test/cagar/MandateCollusion.t.sol`.

## Threat 3: the operator and its keys

- **Registry owner key stolen:** the thief can register a merchant it controls and switch real merchants off. A new
  merchant cannot receive agent holds unless an owner adds it to a mandate, and cannot touch existing holds. Switching a
  merchant off stops its captures; its holds still release to payers. Existing merchants' keys cannot be changed.
- **Merchant `captureKey` stolen:** the thief can capture open holds of that merchant, but the money goes to the
  merchant's registered `payout`, not to the thief. It can also release holds early (money returns to payers).
- **Merchant `quoteSigner` stolen:** the thief can sign quotes for that merchant; an agent hold still needs a mandate
  that lists the merchant and the agent's signature, and stays inside the caps.
- **Relayer key stolen:** the thief can spend the relayer's tQDAY on gas. It cannot forge payer, agent or owner
  signatures, so it cannot open, capture or redirect a hold.

## Threat 4: abuse of the hosted demo

The hosted app holds testnet keys on the server for the demo guest, the demo mandate owner, the demo agent and the
three demo merchants, so a visitor needs no wallet (PRD D7). Anyone can therefore make these accounts act, within limits:

- relayer: per-IP and per-payer per-minute limits, a daily demo-guest limit per IP, a daily transaction cap, a maximum
  guest hold amount and hold length, and only six allowlisted calls (`authorizeWithReceive`, `permitAndRegister`,
  `authorizeByAgent`, `releaseExpired`, `registerMandate`, `revokeWithSig`; ADR 0043). Every call is simulated before it is sent. All numbers live
  under `relayer` in `config/cagar.json`.
- agent: a global daily run cap that survives restarts, a per-IP daily cap and a per-IP daily mandate cap (`agent` in
  `config/cagar.json`); past the cap the last run is replayed with a "Recorded run" label.
- the visitor IP is read from `cf-connecting-ip` only when the connection comes from a Cloudflare range listed in config;
  otherwise from the trusted proxy hop count. A spoofed header from anywhere else is ignored.
- no other site can frame the pages: every answer carries `Content-Security-Policy: frame-ancestors 'none'` and
  `X-Frame-Options: DENY` (`web.securityHeaders`, ADR 0033), so the one-click demo buttons cannot be clickjacked.
- pages run only scripts that carry the per-request nonce or that those scripts load (`script-src` with `'nonce-…'`
  and `'strict-dynamic'`, `web.scriptPolicy`, ADR 0034): markup injected into a page cannot start its own script.
- pages can only send requests to their own server and to the RPC of the networks the build offers (`connect-src`,
  `web.connectPolicy`, ADR 0035), so even a script that did run could not post page data to another host.
- the server keys hold small testnet balances only. Captured demo funds are moved back to the demo guest by
  `scripts/recycle.ts` only when the guest runs low (PRD D17).

## Privacy

- **On chain, public to anyone:** the payer, merchant and agent addresses, every amount, the hold's expiry, the
  merchant's `merchantRef` and, for each capture, the `itemsHash` (`contracts/src/HoldVault.sol`). No name, booking
  detail or line text is written to the chain.
- **Receipt lines are not stored anywhere.** The receipt page rebuilds a capture's lines in the browser from the
  merchant's published price list (`captureItems` in `config/cagar.json`) and shows them only when their hash equals
  the `itemsHash` on chain (`web/src/lib/receipt-lines.ts`, [ADR 0012](decisions/0012-guest-checkout-and-receipt.md)).
- **On the server:** the indexer copies the chain's own events into SQLite (`server/src/indexer/store.ts`), and each
  agent run is kept for audit with its task text, transcript, transaction hashes and token use
  (`server/src/agent/runs.ts`). The server keeps a visitor's IP address in memory only, for the rate limits, and does
  not write it to its database (`server/src/agent/service.ts`, `server/src/relayer/ip.ts`).

## Key storage

- **Payers' keys never reach the server.** A guest or mandate owner signs in their own wallet; the server receives
  signatures only. The relayer cannot forge them ([Threat 3](#threat-3-the-operator-and-its-keys)).
- **Demo keys live in the server's environment** (`.env`, never in git; names in `.env.example`): the relayer, the
  demo guest, the demo owner, the agent and the demo merchants' capture and quote keys, so that a visitor needs no
  wallet. They hold test tokens only.
- **The deployer key is an encrypted Foundry keystore** outside the container and outside git; it is used only to
  deploy contracts and register merchants.

## Out of scope and known limits

- No audit, no formal verification. Do not use these contracts with real money.
- The contracts cannot be upgraded. A defect is fixed by deploying new contracts, updating `config/cagar.json` and
  recording it in [CHANGELOG.md](../CHANGELOG.md); money in old holds still releases through the old vault.
- Front-running a payer's EIP-3009 signature only submits the same hold earlier; it cannot change it.
- Someone else can open a hold of their own under the same `(merchant, merchantRef)` first; the payer's signed hold
  then reverts `HoldExists` and must be signed again with a new reference. No payer money moves
  ([review](SECURITY-REVIEW.md#manual-checklist)).
- Fairness of a charge is off-chain (receipt + price list). Disputes and chargebacks are not part of Cagar.
- The indexer and the web app are read-only views. If they are down, holds still capture, release and expire on-chain.

## Reporting a problem

This is a testnet project for a builder challenge. Report a vulnerability privately through
[private vulnerability reporting](https://github.com/aimanmalib/cagar/security/advisories/new), as described in
[SECURITY.md](../SECURITY.md); other bugs can go in a public issue. Never post a private key. Keys used by the demo
are testnet-only and are rotated by deploying again.
