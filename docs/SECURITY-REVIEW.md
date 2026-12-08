# Static analysis and manual review

This is a review of the contracts in `contracts/src` as deployed on Aevum testnet (chain 44005) on 2026-11-23. It is
not an audit. The contracts cannot be upgraded, so nothing below changed `contracts/src`: a finding that needs a code
change would mean deploying new contracts (see [Out of scope and known limits](SECURITY.md#out-of-scope-and-known-limits)).

## How it was run

Run on 2026-12-08 against commit `0ab5bed` (the `contracts/src` files are the same as at deploy).

| Tool | Version |
|---|---|
| Slither (`slither-analyzer`) | 0.11.6 |
| crytic-compile | 0.4.2 |
| solc | 0.8.24, EVM `shanghai`, optimizer 200 runs (from `contracts/foundry.toml`) |
| Foundry `forge` | 1.8.7 |

```bash
python3 -m venv /tmp/slither-venv && /tmp/slither-venv/bin/pip install slither-analyzer==0.11.6
cd contracts
/tmp/slither-venv/bin/slither . --filter-paths "lib/|test/|script/" --exclude-dependencies
```

Slither ran 102 detectors over 34 contracts (including OpenZeppelin, which `--exclude-dependencies` leaves out of the
results) and reported 21 results: 0 high, 4 medium, 13 low, 4 informational. Two of the low and two of the
informational results are in `src/mocks/MockUSD8.sol`, a test token that is not deployed to Aevum. Three low results are
in `src/Checkout.sol`, the starter kit's example contract, which Cagar does not deploy.

## Findings

Line numbers are the first line of the function Slither names, unless a second line is given.

| Detector | Impact | Where | Decision |
|---|---|---|---|
| `incorrect-equality` | Medium | `src/HoldVault.sol:244` (`_open`), line 249 `t.amount == 0` | False positive. The detector looks for `==` on balances or time that an attacker can nudge. This compares a call argument with zero to refuse empty holds. |
| `unused-return` | Medium | `src/HoldVault.sol:313` (`_checkQuoteSig`), line 316 | False positive. `ECDSA.tryRecover` returns `(signer, error, errorArg)`. The code checks `error` and `signer`; `errorArg` only adds detail to an error that already reverts. |
| `unused-return` | Medium | `src/MandateBook.sol:162` (`reserve`), line 175 | False positive, same reason as above. |
| `unused-return` | Medium | `src/MandateBook.sol:248` (`_signedBy`), line 249 | False positive, same reason as above. |
| `reentrancy-benign` | Low | `src/HoldVault.sol:134` (`authorizeByAgent`) | Accepted. The external call goes to `MandateBook`, which the vault deploys in its constructor and which only the vault may call (`NotVault`). The function is also `nonReentrant`, and the hold is written before any token moves. |
| `reentrancy-benign` | Low | `src/MandateBook.sol:128` (`permitAndRegister`) | Accepted. The external call is `permit` on the token fixed at deploy (tUSD8). Registration checks the owner's signature and refuses an existing mandate id, so a re-entered call can only register the same signed mandate once. |
| `reentrancy-events` | Low | `src/MandateBook.sol:128` (`permitAndRegister`) | Accepted, same call as above. The event is emitted once, after the state it describes is written. |
| `timestamp` | Low | `src/HoldVault.sol:134` (`authorizeByAgent`) | Accepted. Hold expiry and signature deadlines are measured in minutes to days; a block producer moving the timestamp by a few seconds does not change who can capture or release. |
| `timestamp` | Low | `src/HoldVault.sol:155` (`capture`) | Accepted, same reason. `capture` needs `now < expiresAt` and `releaseExpired` needs `now >= expiresAt`, so the two never overlap. |
| `timestamp` | Low | `src/HoldVault.sol:181` (`releaseExpired`) | Accepted, same reason. |
| `timestamp` | Low | `src/HoldVault.sol:244` (`_open`) | Accepted, same reason. |
| `timestamp` | Low | `src/MandateBook.sol:149` (`revokeWithSig`) | Accepted, same reason. |
| `timestamp` | Low | `src/MandateBook.sol:162` (`reserve`) | Accepted, same reason. |
| `timestamp` | Low | `src/Checkout.sol:92`, `src/Checkout.sol:96` | Starter kit example, not deployed by Cagar. Not changed. |
| `timestamp` | Low | `src/mocks/MockUSD8.sol:48`, `src/mocks/MockUSD8.sol:100` | Test token, not deployed to Aevum. |
| `naming-convention` | Informational | `src/HoldVault.sol:227`, `src/MandateBook.sol:231`, `src/mocks/MockUSD8.sol:44` | Kept. `DOMAIN_SEPARATOR()` is the name EIP-2612 and wallets expect. |
| `missing-inheritance` | Informational | `src/mocks/MockUSD8.sol:12` | Test token. It implements the same functions as `IERC3009`. |

## Manual checklist

| Check | Result |
|---|---|
| Reentrancy | Every function that moves tokens in `HoldVault` is `nonReentrant` and writes the hold before the transfer. `MerchantRegistry` holds no tokens. |
| Access control | `capture` and `release` need the merchant's registered capture key. `reserve` and `settle` in `MandateBook` accept only the vault. `MerchantRegistry.register` and `setActive` are `onlyOwner`. `HoldVault` has no owner and no admin function. |
| Replayed signatures | Guest holds use EIP-3009 `receiveWithAuthorization`; the token marks the nonce used, and the nonce is a hash of the hold terms. Agent holds sign a quote hash that includes `merchantRef`, and the hold id `(merchant, merchantRef)` can be opened only once. A mandate id can be registered once, and a revoke can be applied once. All signed messages use EIP-712 domains bound to the contract address and chain id. |
| Expiry | Quotes, agent requests, revokes and mandates all carry a deadline checked against `block.timestamp`. Holds expire at `expiresAt`, after which only a release is possible. |
| Rounding | There is no division in the three contracts. Amounts are `uint128` tUSD8 base units; a capture is refused above what is left, and a release returns exactly `authorized - captured`. |
| Registry owner | The registry owner can add merchants and switch them off. It cannot move money, capture, or change a hold. Switching a merchant off stops new holds and captures; its open holds can still be released and still expire back to the payer. On testnet the owner is the deployer key; mainnet needs a multisig ([Roadmap](../README.md#roadmap)). |
| Hold reference taken first | **Real, not fixed.** Anyone can open a hold with their own tUSD8 under a `(merchant, merchantRef)` pair before the guest's transaction lands, for example by reading the mempool. The guest's transaction then reverts `HoldExists`, and the reference stays used even after that hold is released. The attacker spends gas and locks their own money until the hold ends; no guest money moves. Recovery is to sign again with a new reference. The hosted demo picks a random 32-byte reference for each hold. Checked with a throwaway Foundry test on a copy of the repository: a 1-unit hold with a 1-second expiry blocks the guest's signed hold before and after `releaseExpired`. A fix (binding the hold id to the payer) needs new contracts. |

## Result

No finding moves money that the payer did not sign for, or lets anyone other than the listed merchant capture. The
one real finding, a hold reference taken first, is a sentence in the README [Limitations](../README.md#limitations).
