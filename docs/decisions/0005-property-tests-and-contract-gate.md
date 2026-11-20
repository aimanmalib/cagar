# 0005 — Property tests, fork tests and the contract gate

Date: 2026-11-20 · Status: accepted

## Context

The three contracts cannot be upgraded once deployed, and they hold other people's money. Unit tests (ADR 0003,
0004) check each path with chosen values. Before anything is deployed to Aevum we also want: random inputs on every
state-changing function, properties that must hold after any sequence of calls, the same flows against the real
tUSD8 contract, and a gate that stops coverage or gas from slipping without anyone noticing.

## Decision

- **Fuzzing.** `foundry.toml` runs every fuzz test 10,000 times (`[fuzz] runs`), in `make test` and in CI. Fuzz
  suites live in `contracts/test/cagar/fuzz/` and cover every public function that changes state:
  `authorizeWithReceive`, `authorizeByAgent`, `capture`, `release`, `releaseExpired`, `registerMandate`,
  `permitAndRegister`, `revoke`, `revokeWithSig`, the vault-only `reserve`/`settle`, and the registry's `register`
  and `setActive`. Each test states a property (for example "any amount and hold length either opens within the
  mandate or reverts with the named limit"), not a single example.
- **Invariants.** `contracts/test/cagar/invariant/` drives random sequences (256 runs × 100 calls) of guest holds,
  agent holds on three mandates, captures, releases, expiry releases, time jumps, a revoke and merchant on/off
  switches through `HoldHandler`. After every call:
  1. the vault's token balance equals the sum of what open holds still lock;
  2. per hold, `captured <= authorized`, `captured + released <= authorized`, a closed hold has captured or returned
     all of it, and an open hold has returned nothing;
  3. a mandate's `openExposure` equals the sum of what its open holds still lock, and never exceeds its cap;
  4. tokens are neither created nor lost, captured money reaches only the merchant's payout address, and the agent
     and relayer never receive any.
  The handler bounds its inputs and returns early instead of calling into a sure revert, so runs report 0 reverts.
  `test_handlerPathsDoRealWork` walks every handler action once with fixed inputs, so a handler change that makes
  every call return early fails a normal test instead of leaving the invariants empty. (A per-run "work was done"
  check in `afterInvariant` was tried and dropped: Foundry also produces very short runs, so it failed at random.)
- **Real tUSD8.** `contracts/test/fork/CagarFork.t.sol` deploys the three contracts on a fork of Aevum testnet and runs
  the guest cycle through tUSD8's own `receiveWithAuthorization`, the agent cycle through its own EIP-2612 `permit`,
  a front-run permit, and a replayed or altered authorisation. Fork tests do not fuzz: 10,000 runs would mean
  10,000 rounds of state reads from the public RPC.
- **Gate additions** (`scripts/gerbang-ujian.sh`): coverage of `HoldVault`, `MandateBook` and `MerchantRegistry`
  must stay at or above 95 % of lines and of statements (`COVERAGE_MIN`), measured with the `quick` profile (256
  fuzz runs; the 10,000-run fuzzing has already passed in the unit step). Gas must match
  `contracts/.gas-snapshot` exactly (`make snapshot-check`). The snapshot holds only deterministic unit tests; fuzz
  and invariant gas changes from run to run.
- **Fast loop.** `make test-quick` uses the `quick` profile (256 fuzz runs, 32 invariant runs) for local work.

## Consequences

- An intended gas change needs `make snapshot` and the new `.gas-snapshot` in the same commit, or the gate fails.
- The unit step takes a few minutes in CI (10,000 runs × 27 fuzz tests plus the invariant suite).
- Fuzzing in CI uses a random seed each time, so a rare failure may appear on one run only. Foundry prints the
  counterexample; turn it into a unit test before fixing the bug.

## How to undo

Lower `[fuzz] runs` or `[invariant] runs` in `contracts/foundry.toml`; remove the `coverage` or `gas` step from
`scripts/gerbang-ujian.sh`; delete `contracts/.gas-snapshot` together with the `snapshot-check` step. None of this
touches deployed contracts.
