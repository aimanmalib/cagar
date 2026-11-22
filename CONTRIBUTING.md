# Contributing

Thanks for helping. Cagar moves test tokens between payers, merchants and agents, so changes to the contracts, the
relayer allowlist or the agent's tools get extra scrutiny.

## Set up

Node.js 22 (see `.nvmrc`), pnpm 12 and Foundry 1.8.7. Docker is needed only for `demo/run.sh`.

```sh
git submodule update --init --recursive
pnpm install
make check                   # contracts: build, Shanghai opcode check, unit + fuzz + invariant tests, fork tests
pnpm typecheck && pnpm test  # TypeScript types and vitest
make e2e                     # browser suite on a throwaway chain (Chromium and WebKit)
bash scripts/gerbang-ujian.sh  # everything CI runs, in one go
```

`make help` lists every target. Fork tests and `make fork` read Aevum testnet over its public RPC; no wallet or token is
needed for either.

## Before you open a pull request

- Run `bash scripts/gerbang-ujian.sh`, or at least the parts your change touches.
- A contract change needs a test that fails without it, and the gas snapshot updated on purpose (`make snapshot`).
  The contracts cannot be upgraded, so a change to a deployed contract also needs a CHANGELOG line.
- Values that may change (amounts, limits, intervals, merchants, the price list) go in `config/cagar.json`, not in code.
- User-facing text goes in `locales/en.json` and `locales/ms.json`, in English and Malay with the same keys.
- A change to what the relayer will send, or to the agent's tools, needs a test showing what it now refuses. Read
  [docs/SECURITY.md](docs/SECURITY.md) first.
- Source files stay under 400 lines; split them rather than growing them.
- One topic per pull request; describe how you tested it.

## Reporting security issues

Please don't open a public issue. Use
[private vulnerability reporting](https://github.com/aimanmalib/cagar/security/advisories/new). See
[SECURITY.md](SECURITY.md).

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE) and that you follow the
[Code of Conduct](CODE_OF_CONDUCT.md).
