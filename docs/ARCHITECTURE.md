# Architecture

Cagar has three contracts on Aevum testnet (chain 44005) and one Node process that serves the web app, the HTTP API,
the gasless relayer, the indexer and the keeper. Every value that may change (amounts, limits, intervals, merchants,
price list) is in [`config/cagar.json`](../config/cagar.json); keys are only in `.env`. Each design choice has a
decision record in [`docs/decisions/`](decisions/).

## Parts

```mermaid
flowchart LR
  subgraph Browser
    G[Guest checkout /stay]
    H[Host board /host]
    A[Agent console /agent]
    R[Receipt /r and activity]
  end
  subgraph Node["Node process (Next.js)"]
    API[HTTP API /api/*]
    RL[Relayer: allowlist, simulate, legacy tx]
    MA[Merchant 402 API]
    AG[Booking agent: Claude tool use]
    IX[Indexer: 1,000-block chunks]
    KP[Keeper: releaseExpired]
    DB[(SQLite)]
  end
  subgraph Aevum["Aevum testnet 44005"]
    HV[HoldVault]
    MB[MandateBook]
    MR[MerchantRegistry]
    T[tUSD8 EIP-3009 + EIP-2612]
  end
  G -- one signature --> API
  H --> API
  A --> API
  R --> API
  API --> RL
  API --> MA
  API --> AG
  AG -- quotes --> MA
  AG -- agent hold --> RL
  RL -- pays gas --> HV
  RL --> MB
  HV --> T
  HV --> MR
  HV --> MB
  IX -- eth_getLogs over HTTPS --> HV
  IX --> MB
  IX --> DB
  KP --> DB
  KP --> RL
  API -- reads --> DB
```

| Part | Code | What it does | Decision |
|---|---|---|---|
| `MerchantRegistry` | [`contracts/src/MerchantRegistry.sol`](../contracts/src/MerchantRegistry.sol) | Lists each merchant with a display name and three addresses: `payout` receives captured money, `captureKey` captures and releases, `quoteSigner` signs hold quotes for agents. | [0003](decisions/0003-hold-vault-and-merchant-registry.md) |
| `HoldVault` | [`contracts/src/HoldVault.sol`](../contracts/src/HoldVault.sol) | Holds tUSD8 per hold. `authorizeWithReceive` takes a guest's EIP-3009 authorization, `authorizeByAgent` takes an agent hold under a mandate, `capture` pays the merchant with an `itemsHash`, `release` and `releaseExpired` return the rest to the payer. | [0003](decisions/0003-hold-vault-and-merchant-registry.md) |
| `MandateBook` | [`contracts/src/MandateBook.sol`](../contracts/src/MandateBook.sol) | Stores mandates signed by the owner (EIP-712): agent, per-hold cap, open-exposure cap, longest hold, expiry, up to 8 merchants. Tracks open exposure; `revoke` stops new holds at once. | [0004](decisions/0004-mandate-book-and-agent-holds.md) |
| Relayer | [`server/src/relayer/`](../server/src/relayer/) | Pays gas for six calls only, simulates each before sending, sends legacy (type 0) transactions, keys every request by hold or mandate id so a repeat sends nothing, and rate-limits per IP, per payer and per day. | [0008](decisions/0008-gasless-relayer.md) |
| Indexer and keeper | [`server/src/indexer/`](../server/src/indexer/), [`server/src/keeper/`](../server/src/keeper/) | The indexer polls `eth_getLogs` in chunks of at most 1,000 blocks (the public RPC limit; there is no WebSocket), waits for 2 confirmations and re-reads the last 20 blocks. The keeper asks the relayer to call `releaseExpired` for expired holds every 60 s. | [0009](decisions/0009-indexer-and-keeper.md) |
| SDK | [`packages/cagar-sdk/`](../packages/cagar-sdk/) | ABIs, typed data for EIP-3009 and EIP-712, signing helpers, a client for the relayer and the 402 API, and the receipt checker. | [0010](decisions/0010-sdk-and-merchant-402-api.md) |
| Merchant 402 API | [`server/src/merchant/book.ts`](../server/src/merchant/book.ts) | A booking without a hold gets HTTP 402 with a quote signed by the merchant's `quoteSigner`; the retry with `X-Cagar-Hold` gets 200 once that hold is on chain. | [0010](decisions/0010-sdk-and-merchant-402-api.md) |
| Booking agent | [`server/src/agent/`](../server/src/agent/) | Claude with four tools (`search_stays`, `request_quote`, `place_hold`, `hold_status`). Listing text is passed as data between markers. A tool guard checks the mandate first; with "Assume the model is compromised" on, the guard is off and the contract is the only check. | [0015](decisions/0015-booking-agent.md) |
| Web app | [`web/src/app/`](../web/src/app/) | Judge path, guest checkout, receipt, host board, agent console, activity and docs, in English and Malay from [`locales/`](../locales/). | [0011](decisions/0011-web-shell-i18n-and-judge-path.md) |
| MCP server | [`packages/cagar-mcp/`](../packages/cagar-mcp/) | `place_hold`, `hold_status` and `mandate_info` for any MCP client; the agent key stays in that process. | [0018](decisions/0018-mcp-server.md) |

## Guest hold: one signature, no gas

```mermaid
sequenceDiagram
  participant Guest
  participant App as Cagar API
  participant Relayer
  participant Vault as HoldVault
  participant Token as tUSD8
  participant Host
  Guest->>App: POST /api/merchants/{id}/book
  App-->>Guest: 402 + quote signed by the merchant
  Guest->>Guest: sign ReceiveWithAuthorization (nonce binds hold id, payer, amount, expiry)
  Guest->>Relayer: POST /api/relay/authorize
  Relayer->>Vault: simulate, then authorizeWithReceive (legacy tx, relayer pays gas)
  Vault->>Token: receiveWithAuthorization(guest → vault)
  Guest->>App: POST /api/merchants/{id}/book + X-Cagar-Hold
  App-->>Guest: 200 booking
  Host->>Vault: capture(holdId, amount, itemsHash), once or more
  Vault->>Token: transfer to merchant payout
  alt host releases
    Host->>Vault: release(holdId)
  else hold expires
    Relayer->>Vault: releaseExpired(holdId), sent by the keeper
  end
  Vault->>Token: transfer the rest back to the guest
```

The authorization nonce is `keccak256(holdId, payer, amount, expiresAt)` and the vault recomputes it, so the relayer
cannot change the amount, the merchant or the expiry of a signed hold. Only `receiveWithAuthorization` is used, so
nobody but the vault can submit the authorization.

## Agent hold: a mandate, not spending power

```mermaid
sequenceDiagram
  participant Owner
  participant Book as MandateBook
  participant Agent
  participant Merchant as Merchant 402 API
  participant Vault as HoldVault
  Owner->>Book: permitAndRegister(permit, mandate, ownerSig), relayed
  Agent->>Merchant: request_quote
  Merchant-->>Agent: 402 + HoldQuote signed by quoteSigner
  Agent->>Vault: authorizeByAgent(mandateId, quote, quoteSig, deadline, agentSig), relayed
  Vault->>Book: check agent, merchant list, per-hold cap, open exposure, longest hold, expiry, revoked
  alt inside the mandate
    Vault->>Vault: pull tUSD8 from the owner, open the hold
  else outside
    Vault-->>Agent: named revert, e.g. OverPerHoldCap or MerchantNotAllowed
  end
  Owner->>Book: revoke(mandateId), no new holds from here
```

The agent's key can sign hold requests only. `capture` needs the merchant's `captureKey`, and money leaves a hold only
to the merchant's registered `payout` or back to the payer, so an agent cannot send tUSD8 anywhere. The worst a
compromised agent can do is lock up to `maxOpenExposure` of the owner's allowance until the holds expire. The threat
model, including a merchant that colludes with an agent, is in [SECURITY.md](SECURITY.md).

## Aevum specifics

| Platform fact | How Cagar handles it |
|---|---|
| Shanghai EVM | `evm_version = "shanghai"` in [`contracts/foundry.toml`](../contracts/foundry.toml); the build fails on `MCOPY`, `TSTORE`/`TLOAD` or blob opcodes. |
| Legacy transactions only | The relayer and scripts send type 0 transactions with the gas price read from the node ([`server/src/relayer/chain.ts`](../server/src/relayer/chain.ts)). |
| `eth_getLogs` at most 1,000 blocks, no WebSocket | The indexer polls over HTTPS in chunks of `indexer.chunkBlocks` (1,000). |
| tUSD8 has 6 decimals and EIP-712 domain `tUSD8` / `2` | [`packages/cagar-sdk/src/typed-data.ts`](../packages/cagar-sdk/src/typed-data.ts); fork tests sign against the real token. |

## Where state lives

| State | Where | Lost on restart? |
|---|---|---|
| Holds, mandates, merchants | The three contracts | No |
| Indexed events, activity counts | SQLite file at `CAGAR_DB` | No; rebuilt from the chain if deleted |
| Relayer idempotency keys and rate-limit windows | Memory | Yes; a repeat after a restart is stopped by the contract (`HoldExists`, `MandateExists`) |
| Agent runs (transcript, tx hashes) | SQLite file at `CAGAR_AGENT_DB` | No |

## When something fails

Every refusal reaches the page as a code, and the page turns it into one sentence in its own language
([`web/src/lib/relay-errors.ts`](../web/src/lib/relay-errors.ts), [ADR 0022](decisions/0022-failure-states-in-the-ui.md)).
A contract revert also shows the error's name, for example "(contract error: `OverExposureCap`)". Limits named
below are keys in [`config/cagar.json`](../config/cagar.json).

| What fails | What the visitor sees | What the system does |
|---|---|---|
| The visitor's connection, or the app restarting | Banner `banner.serverDown` | The banner asks `/api/status` every `web.statusPollSeconds` and clears on the next good answer. |
| The Aevum RPC | Banner `banner.rpcDown`; a send fails with `unavailable` | The relayer retries timeouts, dropped connections and stale nonces up to `relayer.retry.attempts` times with backoff. Reverts are never retried. |
| The indexer trails the chain | Banner `banner.indexerBehind` | Shown past `web.indexerLagBlocks`. Every poll rereads the last `indexer.rescanBlocks` blocks, so a short reorg leaves no stale rows. |
| A contract check | `tx_reverted`, `tx_reverted_host` or the revert name | The relayer simulates first, so a refused call usually costs no gas and nothing is held. |
| The same hold sent twice | `hold_exists` or `in_flight` | Idempotency key per `holdId` (per mandate for registrations); after a restart the contract refuses the repeat. |
| Too many requests | `rate_limited` or `daily_limit` | `relayer.perIpPerMinute`, `perPayerPerMinute`, `demoGuestPerIpPerDay` and `dailyTxLimit`. |
| A server key without gas | `relayer_out_of_gas`, `merchant_out_of_gas` or `owner_out_of_gas` | Nothing is sent. The operator refills the key from the faucet. |
| The demo guest wallet holds less tUSD8 than one guest hold (`guestHold.amount`) | `demo_guest_low` | The relayer reads the guest's balance before it signs, so nothing is signed or sent and the visitor's `demoGuestPerIpPerDay` count is not used. The answer carries `retryAt`/`retrySeconds`: the first expiry of the guest's open holds that brings it back to one hold, plus one keeper round, or null when only a refill will (ADR 0054). The checkout reads the same answer from `GET /api/relay/status` and hides Place another hold. `deploy/monitor.sh` warns at `balances.guestTokenBelow`. |
| The keeper cannot release an expired hold | Nothing; the hold stays open | It tries again every `keeper.intervalSeconds`, and after `keeper.alertAfterFailures` failed rounds in a row sends one warning through `CAGAR_NOTIFY_CMD`. Anyone can still call `releaseExpired`. |
| The wallet | `user_rejected` or `duplicate_rpc` | Nothing was signed. A failed balance read offers Try again. |
| The agent | `busy`, `unknown_mandate`, `other_agent` or `not_demo` | The request is refused before the agent acts; no hold is placed. |
| The agent's run caps (`agent.runsPerDay`, `runsPerIpPerDay`) | A recorded run of the same preset or words in the same mode, labelled Replay; with none, `limit_no_recording` | Nothing new is sent. A different task's run is never shown in its place. |
| Demo or request problems | `demo_off`, `bad_request` or `not_found` | The request is refused before anything reaches the chain. |

Anything else reads as `errors.code.generic`, "Something went wrong. Try again."
