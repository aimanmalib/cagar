# 0055 — The agent line and the stolen-key totals in the hero

Date: 2026-12-08 · Status: accepted

## Context

The agent mandate (a model can place a hold and can never pay anyone) and the measured stolen-key totals (15.00 tUSD8
taken from a spending budget, 0 from a hold mandate, `contracts/test/compare/BudgetVsMandate.t.sol`) only appeared far
down the home page, in the third step and the "Measured on Aevum testnet" section. A reader who stops at the first screen
saw a deposit product and nothing about agents.

## Decision

- The existing hero (`web/src/components/home/Hero.tsx`, no new page or route) gains two lines on the first screen, on
  desktop (1440 × 900) and on a phone (iPhone 13, 390 × 844), in English and Malay:
  - under the lede, `home.hero.agent`: "An AI agent can place the deposit. It can never pay anyone.", in the ink colour,
    one step above the lede;
  - right under it, before the two buttons, `home.hero.proof`: "Agent key stolen: the same six attacks took {budget} {symbol} from a
    spending budget, {mandate} from a hold mandate (test).", linked to the forge test on GitHub (`web.repoUrl` + the
    test path), with a drawn lock icon.
- The figures are not copied: `{budget}` and `{mandate}` are filled from `home.measured.budget.value` and
  `home.measured.mandate.value`, which `web/src/lib/measured.test.ts` already ties to `docs/TEST-RESULTS.md`.
- The main button stays on the first phone screen and above the device frames (ADR 0049, 0053); the e2e screen check
  now also measures the two new lines there.

## Consequences

- The phone hero is longer by the two lines; their type steps down on screens under 960 px, and under 431 px the lede's
  line height and the gaps around the buttons shrink, so the main button keeps its place on the first screen. The device
  frames still follow below on a phone.
- The README's first paragraph carries the same two sentences.

## How to undo

Revert the commit. The two locale keys and the two paragraphs are additive; nothing else reads them.
