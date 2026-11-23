# 0032 — "Under the hood" section on the home page

Date: 2026-11-23 · Status: accepted

## Context

The home page (`/`) had three sections under the hero: the judge guide, the three steps and the live counts. A judge
who wanted to check what the demo runs on had to leave for `/docs` or the README to find the contract addresses, and
nothing on the page pointed at the SDK that the "reuse it" criterion asks about.

## Decision

- **A fourth section, "Under the hood", after the live counts**, with three cards:
  1. the three contracts of this server's network (`HoldVault`, `MandateBook`, `MerchantRegistry`) with what each one
     enforces and its address, linked to the network's explorer when the network has one;
  2. the SDK, linked to `web.sdkUrl` in `config/cagar.json`;
  3. the docs page `/docs`.
- **Addresses come from the network config the page already receives**, so the live site shows the pinned Aevum
  addresses and a fork or anvil shows its own. A network without contracts shows a sentence instead of a list.
- **`web.sdkUrl` is validated like `web.repoUrl`** (an https URL); `scripts/lib/config.test.ts` covers a bad value.
- Text in `locales/en.json` and `locales/ms.json` under `home.hood`. Contract names stay as code names in both
  languages. Desktop: the contracts card is wider than the two link cards; at 900 px and below the cards stack.
- `e2e/pages.spec.ts` checks on every browser project and in both languages that the section lists three addresses,
  that the SDK link points at `web.sdkUrl`, and that the page has four `h2` sections.

## How to undo

Remove `web/src/components/home/UnderTheHood.tsx` and its line in `web/src/app/page.tsx`, the `home.hood` keys from
both locale files, the `.hood*` rules from `web/src/app/globals.css`, `web.sdkUrl` from `config/cagar.json` and
`scripts/lib/config.ts` (and its test line), and the "Under the hood" check in `e2e/pages.spec.ts`. Redeploy.
