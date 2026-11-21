# 0014 — Browser suite on two engines

Date: 2026-11-21 · Status: accepted

## Context

PRD G3 and H7 ask for end-to-end browser tests of every screen on Chromium at 1440 px and on WebKit with an iPhone 13
profile, in English and Malay, run the same way on the build host and in CI. Until now the guest and host paths were
two Python Playwright scripts (`e2e/guest_path.py`, `e2e/host_path.py`, ADR 0012 and 0013) run by hand against a fork
that had to be started, deployed and funded by hand. CI ran no browser at all.

## Decision

- **`@playwright/test` (pinned) at the workspace root**, `playwright.config.ts`, tests in `e2e/*.spec.ts`
  (typechecked with `e2e/tsconfig.json`). The two Python scripts are replaced by `guest.spec.ts` and `host.spec.ts`
  with the same steps and assertions. A root dependency is also what makes the CI workflow install the browsers.
- **Projects.** `chromium-1440` and `webkit-iphone13` run every spec: the guest flow, the host flow and the screen
  checks. `chromium-320` runs only the screen checks (layout at the narrowest width, house rule).
- **Screen checks (`pages.spec.ts`)**, for each of `/`, `/docs`, `/stay/<listing>`, `/r/<open hold>`, `/r/<bad id>`,
  `/host`, `/activity` and an unknown path, in `en` and `ms`: no uncaught page error; no sideways scroll after
  scrolling down; `<html lang>` and the navigation in the chosen language; on a Malay page none of the English UI
  strings (each `locales/en.json` string whose Malay text differs, cut at placeholders, fragments of 16+ characters)
  appears. One screenshot per screen and project.
- **`scripts/e2e.sh` owns the stack**: a free-port anvil chain (`--network anvil`, MockUSD8; default, used in CI) or
  a local fork of Aevum (`--network fork`, real tUSD8, needs the public RPC), one block a second for the indexer's
  confirmations; `make deploy-local`/`deploy-fork` with `config/cagar.json`; the demo guest funded; `next build`
  (up to three tries, a known transient Next error) and `next start` with the indexer and keeper; the suite; then
  everything it started is stopped and its folder deleted. The run fails unless it reports at least one test, no
  failure, no retry and no skip (`retries: 0`).
- **Test copy of the config.** The suite places more demo holds and host actions from one IP than a visitor may,
  so the stack writes a copy of `config/cagar.json` with the relayer and host per-IP limits raised and starts the
  app with it (`CAGAR_CONFIG`). Amounts, items, merchants and every other value are unchanged. The limits are
  covered by the relayer and host-desk unit tests.
- **CI.** `scripts/gerbang-ujian.sh` runs `scripts/e2e.sh --network anvil` after the cycle step.

## Consequences

- One command runs the whole browser check, on the host (through the shared browser queue) and in CI.
- CI time grows by one `next build` and the suite (minutes); the workflow timeout covers it.
- The suite does not test the Aevum RPC itself; `--network fork` on the host does, and A1 onwards on Aevum.

## How to undo

Remove `scripts/e2e.sh` from `scripts/gerbang-ujian.sh`. The specs and the config can stay unused, or be deleted
together with the root `@playwright/test`, `typescript` and `@types/node` dev dependencies.
