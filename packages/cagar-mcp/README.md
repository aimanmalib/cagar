# @cagar/mcp

A small [MCP](https://modelcontextprotocol.io) server (stdio) that lets an MCP client hold a tUSD8 deposit under an
owner's mandate. It wraps `@cagar/sdk`; the contract enforces the mandate. Design and limits: ADR 0018
(`docs/decisions/0018-mcp-server.md`).

| Tool | Input | What it does |
|---|---|---|
| `place_hold` | `merchantId`, optional `mandateId` | Gets the merchant's signed quote (HTTP 402), signs the agent's hold request for it unchanged, sends it through the gasless relayer, waits for the receipt, confirms the booking. |
| `hold_status` | `holdId` | Reads the hold from the vault: open or closed, held, charged, returned, remaining, expiry. |
| `mandate_info` | optional `mandateId` | Reads the mandate: caps, open exposure, what can still be held, merchants, end date, revoked. |

No tool takes an amount, a payee or a hold length. A refused hold returns `isError: true` with the contract's error
name in `revert` (for example `MerchantNotAllowed`), and nothing is sent.

## Run

From a clone, after `pnpm install`:

```sh
CAGAR_URL=https://your-cagar-server \
CAGAR_RPC_URL=https://rpc-test.qday.info \
CAGAR_HOLD_VAULT=0x… CAGAR_MANDATE_BOOK=0x… \
CAGAR_AGENT_KEY=0x… CAGAR_MANDATE_ID=0x… \
pnpm --silent --filter @cagar/mcp start
```

| Variable | |
|---|---|
| `CAGAR_URL` | Cagar server: relayer (`/api/relay/*`) and merchant 402 API (`/api/merchants/<id>/book`) |
| `CAGAR_RPC_URL` | JSON-RPC of the chain the vault is on; the chain id is read from it |
| `CAGAR_HOLD_VAULT`, `CAGAR_MANDATE_BOOK` | contract addresses |
| `CAGAR_AGENT_KEY` | the agent's private key; the owner's mandate must name its address. Testnet only. |
| `CAGAR_MANDATE_ID` | optional default mandate |
| `CAGAR_CONFIG` | optional path to `cagar.json` (default: this repository's `config/cagar.json`, block `mcp`) |

In an MCP client configuration, start the binary with the package's own `tsx` so nothing but the protocol reaches
stdout:

```json
{
  "mcpServers": {
    "cagar": {
      "command": "/path/to/cagar/packages/cagar-mcp/node_modules/.bin/tsx",
      "args": ["/path/to/cagar/packages/cagar-mcp/src/bin.ts"],
      "env": { "CAGAR_URL": "…", "CAGAR_RPC_URL": "…", "CAGAR_HOLD_VAULT": "…", "CAGAR_MANDATE_BOOK": "…", "CAGAR_AGENT_KEY": "…" }
    }
  }
}
```

## Test

`pnpm exec vitest run packages/cagar-mcp` (no network). End to end on a local chain:
`pnpm --filter @cagar/server mcp-smoke --network anvil --rpc <url> --deployment <file>` (the test gate runs it).
