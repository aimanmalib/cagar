# Build log

One line per day.

- 2026-11-20 — Copied Aevum Starter Kit (`e87bcff`), pinned submodules, pnpm 12 lockfile, test gate script and Depot CI workflow (ADR 0001). Fresh testnet wallets for every role, deployer as an encrypted keystore, `.env.example` (ADR 0002). `MerchantRegistry` + `HoldVault` guest holds (authorize, itemised capture, release, expiry release) with 42 unit tests, 100 % line coverage (ADR 0003). `MandateBook` (register, permit + register, revoke, revoke by signature) and `authorizeByAgent` with open exposure, 39 more unit tests covering all 18 spec errors; line coverage HoldVault 97.8 %, MandateBook 100 % (ADR 0004). Property tests: 24 new fuzz tests at 10,000 runs each, 4 invariants over random hold/mandate sequences, 4 fork tests on the real tUSD8 (EIP-3009 and permit); gate now checks core coverage ≥ 95 % and a gas snapshot (ADR 0005).
