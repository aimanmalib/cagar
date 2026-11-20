# Test results

Measured numbers only. Each section says how it was measured, so anyone can run it again. Sections for the live
Aevum cycles and the agent drill are added when those are measured.

## H1 — Contracts (local, 2026-11-20)

Foundry 1.8.7, solc 0.8.24, `evm_version = "shanghai"`, commit with ADR 0005.

| What | Result | How to run |
|---|---|---|
| Unit, fuzz and invariant tests | 118 passed, 0 failed (147 s) | `make test` |
| Fuzz tests | 27, each 10,000 runs, all pass | `make test` |
| Invariant suite | 4 invariants, 256 runs × 100 calls (25,600 calls), 0 reverts, all hold | `make test` |
| Fork tests against the real tUSD8 on Aevum testnet | 7 passed (4 for Cagar: EIP-3009 guest cycle, permit + mandate agent cycle, front-run permit, replay/tamper rejected) | `make test-fork` |
| Gas snapshot | 89 deterministic unit tests, matches `contracts/.gas-snapshot` | `make snapshot-check` |
| Shanghai opcode check | no `MCOPY`, `TSTORE`/`TLOAD` or blob opcodes | `make build` |

### Coverage (`make coverage`)

| Contract | Lines | Statements | Branches | Functions |
|---|---|---|---|---|
| `HoldVault` | 97.83 % (90/92) | 98.32 % (117/119) | 100.00 % (24/24) | 95.24 % (20/21) |
| `MandateBook` | 100.00 % (84/84) | 99.08 % (108/109) | 96.00 % (24/25) | 100.00 % (16/16) |
| `MerchantRegistry` | 100.00 % (16/16) | 100.00 % (21/21) | 100.00 % (4/4) | 100.00 % (5/5) |

The gate fails if lines or statements of any of these three drop below 95 %.

### Gas per call (local, MockUSD8)

From `FOUNDRY_PROFILE=quick forge test --no-match-path 'test/{fork,cagar/invariant}/*' --gas-report` in
`contracts/`. Median of all calls made by the unit and fuzz tests, including calls that revert, so it is a guide
only; gas on Aevum with the real tUSD8 is measured separately.

| Function | Median gas |
|---|---|
| `HoldVault.authorizeWithReceive` | 183,764 |
| `HoldVault.authorizeByAgent` | 200,633 |
| `HoldVault.capture` | 73,234 |
| `HoldVault.release` | 94,084 |
| `HoldVault.releaseExpired` | 79,672 |
| `MandateBook.registerMandate` | 196,062 |
| `MandateBook.permitAndRegister` | 252,661 |
| `MandateBook.revoke` | 24,275 |
| `MandateBook.revokeWithSig` | 26,038 |
