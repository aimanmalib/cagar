# Cagar

Pre-authorized holds for tUSD8 on Aevum testnet: a guest authorizes a maximum amount without paying gas, the
merchant captures the final amount with an itemized receipt, and the rest returns to the guest when the hold
expires. AI agents can place holds only inside a mandate the owner signs; they cannot pay anyone.

Entry for Aevum Builder Challenge #1. Work in progress: this repository currently contains the starting point
(contracts, app and helpers from the starter kit) and the test gate.

Based on Aevum Starter Kit (MIT, PQA Labs). See [NOTICE.md](NOTICE.md).

## Run the checks

Requires Node 22, pnpm 12 and Foundry.

```bash
git submodule update --init --recursive
pnpm install
bash scripts/gerbang-ujian.sh   # build, Shanghai check, unit + fork tests, types, cycle (a) on anvil, secret scan
```

## Run the demo with Docker only

```bash
git clone --recursive <this repository> && cd cagar
bash demo/run.sh          # builds the image, forks Aevum testnet locally, deploys, serves http://127.0.0.1:3000
```

No wallet, key or token: the demo guest and demo owner are funded on the local fork. Ctrl+C stops and removes
everything. Details in [ADR 0019](docs/decisions/0019-one-command-demo.md).

## Run a guest hold cycle on a local fork

No wallet or funds needed: a fork of Aevum testnet with the real tUSD8 and anvil's public test accounts.
Demo values (amounts, capture items, merchants) live in `config/cagar.json`.

```bash
make fork                 # terminal 1: local copy of Aevum testnet on 127.0.0.1:8555
make deploy-fork          # terminal 2: deploy the three contracts and register the demo merchants
make cycle-a              # authorize 1.00 (gasless for the guest), capture 0.15 and 0.20, release the rest
```

## Hold from any MCP client

`packages/cagar-mcp` is a stdio MCP server with three tools, `place_hold`, `hold_status` and `mandate_info`. It holds
the agent key, takes only a merchant id from the model and leaves every limit to the contract. Setup:
[packages/cagar-mcp/README.md](packages/cagar-mcp/README.md).

## Security

What a compromised agent, a malicious merchant or a stolen operator key can and cannot do, and the limits that are
left open: [docs/SECURITY.md](docs/SECURITY.md). Changes, including any contract redeployment: [CHANGELOG.md](CHANGELOG.md).
