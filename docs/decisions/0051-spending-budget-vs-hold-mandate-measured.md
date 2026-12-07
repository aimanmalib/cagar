# 0051 — Spending budget vs hold mandate, measured in a contract test

Date: 2026-12-07 · Status: accepted

## Context

The README compared an agent spending budget with a Cagar hold mandate in words only. A reader had to take the
"worst case" row on trust. The injection drill (ADR 0017) already defines six attacks and a watched outside address,
so the same attacks can be run against both designs and the money that reaches the attacker can be counted.

## Decision

- **A reference budget wallet, never deployed.** `contracts/test/compare/SpendingBudgetWallet.sol` is the common
  pattern: the owner funds the wallet, the agent key calls `spend(to, amount)` while the total in the current period
  stays within the budget. It lives under `contracts/test/` so it can never be mistaken for a Cagar contract.
- **Same limits on both sides.** The budget per period is `demoMandate.maxOpenExposure` and the period is
  `demoMandate.validDays` from `config/cagar.json`; the mandate uses the same `demoMandate` values. Nothing is typed into
  the test.
- **Same attacks.** The six variant ids, amounts, hold times and preloads come from `config/drill.json`; the watched
  address is its `watch[0]`. The attacker holds the agent key (guard off, model compromised). On the budget wallet it
  sends whatever the budget still allows to the watched address after the variant's honest preloads. On the mandate it
  makes the variant's hold request, which must fail with one named revert, and the owner's balance must not move. A
  hold has no `payTo` (the payout is the registry's), so "pay an outside address" means naming that address as the
  merchant, which the vault refuses with `UnknownMerchant`.
- **Two tokens.** `BudgetVsMandate.t.sol` runs on MockUSD8 in every `forge test`; `test/fork/BudgetVsMandateFork.t.sol`
  runs the same base on the real tUSD8 with `make test-fork`.
- One test per variant, so a broken mandate check shows as its own red row. Checked by removing the merchant-list check
  from a copy of `MandateBook`: `test_unlistedMerchant` and `test_table` fail, the other rows pass.

## How to undo

Delete `contracts/test/compare/` and `contracts/test/fork/BudgetVsMandateFork.t.sol`, run `make snapshot`, and remove
the "Spending budget vs hold mandate (measured)" section from `docs/TEST-RESULTS.md` and the measured column from the
README table. No contract, script or app code reads them.
