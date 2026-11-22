# Security policy

Cagar runs on Aevum testnet with test tokens only. There is no mainnet deployment and no real money at stake, but a
flaw in the contracts or the relayer is still worth fixing before anyone copies the code.

## Reporting a vulnerability

Please don't open a public issue. Use
[private vulnerability reporting](https://github.com/aimanmalib/cagar/security/advisories/new); it reaches only the
maintainer. Include what you found, how to reproduce it (a Foundry test or a request body is ideal) and what an
attacker gains. Never include a private key, not even a testnet one.

## Scope

- The contracts in `contracts/src/` (`HoldVault`, `MandateBook`, `MerchantRegistry`).
- The relayer, the merchant 402 API, the host board and the agent routes in `server/`.
- The SDK in `packages/cagar-sdk/` and the MCP server in `packages/cagar-mcp/`.

The starter-kit example `contracts/src/Checkout.sol` is kept for reference and is not part of Cagar.

## Supported versions

Only the contracts listed in `config/cagar.json` for Aevum testnet and the `main` branch. The contracts cannot be
upgraded; a fix means a new deployment, a config change and a line in [CHANGELOG.md](CHANGELOG.md).

What each party can and cannot do, and the limits that are left open, are in the threat model:
[docs/SECURITY.md](docs/SECURITY.md).
