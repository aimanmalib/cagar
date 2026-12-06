# 0046 — Explorer source verification prepared and checked, sent only once the repository is public

Date: 2026-12-06 · Status: accepted

Extends: PRD D14 (no explorer verification before the repository is public), ADR 0023 (Aevum deployment).

## Context

Judges read contracts on the explorer. Verifying them publishes their source, which PRD D14 holds back until this
repository is public, and the step then has to work the first time. The contracts cannot be upgraded, so the source
in this repository must compile to exactly the code on chain: any drift found after the repository opens would mean
a new deployment. The deploy broadcast (`contracts/broadcast/Deploy.s.sol/44005/run-latest.json`) records the
constructor arguments of MerchantRegistry and HoldVault; MandateBook is created inside the HoldVault constructor,
so the broadcast lists only its init code.

## Decision

- **`scripts/verify-explorer.sh`** (bash 3.2 and up) prepares the Blockscout verification of the three contracts on
  `networks.aevum.explorer`. Addresses come from `config/cagar.json`, constructor arguments from the broadcast, and
  compiler settings from `contracts/foundry.toml` (solc 0.8.24, `shanghai`, 200 optimizer runs; the script stops if
  the toml no longer says so). The broadcast and the config must name the same addresses.
  - Default (`--show-standard-json-input`): writes each contract's standard JSON input and ABI-encoded constructor
    arguments to `state/verify/` (ignored by git). Nothing is sent to the explorer. Forge reads the public solc
    release list from `binaries.soliditylang.org` to resolve the compiler version; that is its only outside request.
  - `--check`: also compiles each input with solc 0.8.24 and compares the runtime bytecode with `eth_getCode` on
    Aevum. Immutable slots (token, registry, MandateBook, the EIP-712 domain cache) are zeroed on both sides at the
    offsets solc reports, because the constructor writes them. The metadata trailer is compared, not stripped: it
    already matches, and keeping it catches any source change, comments included.
  - `--hantar`: submits through `forge verify-contract --verifier blockscout`. It asks GitHub's public API, without
    credentials, whether `web.repoUrl` is public and sends nothing while it is not.
- MandateBook's arguments are rebuilt as `(token, vault)` from the HoldVault entry and must be the tail of its
  recorded init code.
- The test gate runs `--check` after the unit tests, with the same allowed skip as the fork step when the Aevum RPC
  is unreachable.

## Checks

- `scripts/lib/verify-plan.test.ts`: the plan from a fixture and from the tracked broadcast and config; refusal of
  a broadcast that disagrees with the config, of MandateBook init code without `(token, vault)` and of non-address
  arguments; masking and first-difference reporting; the shell script with fake forge, cast and curl writes six
  files with only `--show-standard-json-input` calls, refuses `--hantar` for a private repository without calling
  forge, and submits three contracts when the repository is public.
- A source changed by one comment line no longer matches (first difference in the metadata trailer); see
  `docs/TEST-RESULTS.md` "Explorer verification inputs".

## Undo

Delete `scripts/verify-explorer.sh`, `scripts/verify-explorer.ts`, `scripts/lib/verify-plan*.ts` and the `verify`
step in `scripts/gerbang-ujian.sh`, or revert the commit. The contracts are not touched; verification can still be
done by hand with `forge verify-contract`.
