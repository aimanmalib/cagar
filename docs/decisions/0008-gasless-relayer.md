# 0008 — The gasless relayer as a framework-free server package

Date: 2026-11-21 · Status: accepted

## Context

Guests, mandate owners and agents only sign; someone has to submit their signatures and pay gas (PRD D6). The
relayer route is public, so every request it accepts costs the relayer's tQDAY. The kit's relayer is one Next route
for its Checkout contract with its limits written in code. Cagar needs five calls, a demo guest mode (PRD D7), the
limits in `config/cagar.json`, and the same code driven by the API route, the agent backend and the keeper.

## Decision

- **`server/` (`@cagar/server`) holds the relayer with no web framework in it.** `createRelayer(...)` takes the
  config, the deployment and a small chain interface (`RelayChain`), and `handle(action, body, {headers})` returns a
  status and JSON body. Tests drive it with a fake chain; `server/src/relay-smoke.ts` drives it against a real anvil
  chain in the gate; `web/src/app/api/relay/[action]/route.ts` is an adapter of about 50 lines.
- **Allowlist.** Only `authorizeWithReceive` (`authorize`, `demo-authorize`), `registerMandate`, `permitAndRegister`,
  `authorizeByAgent` (`agent-hold`) and `releaseExpired` are relayed, only to the deployed vault and mandate book,
  and only for merchants listed in the config. Each body is parsed field by field (addresses, 32-byte values,
  amounts as decimal strings of base units, 65-byte signatures); guest holds above `maxGuestHoldAmount`, holds longer
  than `maxHoldSeconds` and signature windows longer than `maxSignatureSeconds` are refused before any RPC call.
- **Order of checks:** per-IP limit → parse → (demo: per-IP daily demo limit, server signs as the demo guest) →
  per-payer limit → idempotency claim → existing hold refused → daily cap → simulate → send → remember the hash.
  A simulation revert returns HTTP 422 with the contract error name (`HoldNotExpired`, `OverPerHoldCap`, …).
- **Idempotency** by `hold:<holdId>`, `release:<holdId>` or `mandate:<mandateId>` (the id is read from the
  contract). A duplicate in flight gets 409; a duplicate after sending gets the first hash back (`replayed: true`)
  for `replaySeconds`, so a client retrying after a lost response does not get an error.
- **Sending:** legacy transactions (Aevum has no EIP-1559), gas estimated + 20 %, gas price read from the node.
  Nonces come from one queue per process: read once from the node ("pending"), counted up locally, and dropped
  after any failed send so a rejected transaction cannot leave a gap. RPC timeouts, 429/5xx and nonce errors are
  retried with exponential backoff (`retry` in the config); reverts are never retried.
- **Visitor IP.** The peer is the address our own proxy appended last to `X-Forwarded-For`
  (`trustedProxyHops`, traefik = 1; 0 = the socket address). `cf-connecting-ip` is used only when that peer is in
  Cloudflare's published ranges (`cloudflareRanges`, copied from cloudflare.com/ips-v4 and ips-v6), otherwise the
  peer itself is the rate-limit key. IPv6 visitors are bucketed by /64.
- **Demo guest.** "Use demo guest" signs the guest's EIP-3009 authorization on the server with the demo guest key
  and then takes exactly the path of a wallet-signed hold. All demo holds share one payer bucket (the demo guest),
  which doubles as a global demo throttle.
- **Limits live in memory**, which is right for the single `next start` process the demo runs. Several instances
  would each count separately and need a shared store.
- In a bundle (`next start`), `CAGAR_CONFIG` gives the path of `config/cagar.json`; `CAGAR_NETWORK` picks the
  network, `CAGAR_RPC` and `CAGAR_DEPLOYMENT` override the RPC and deployment file.

## Consequences

- The kit's Checkout relayer (`web/src/app/api/relay/route.ts`) stays until the Checkout pages are replaced; the
  Cagar actions live under `/api/relay/<action>` beside it.
- Updating Cloudflare's ranges is a config change. A stale list fails safe: visitors behind a new Cloudflare range
  are limited by Cloudflare's address (stricter), never by a header they wrote.

## How to undo

Remove `server/`, its line in `pnpm-workspace.yaml`, `web/src/app/api/relay/[action]/`, the `@cagar/server`
dependency in `web/package.json`, the `relayer` block of `config/cagar.json` with its validation, and the
`relay-smoke` lines in `scripts/gerbang-ujian.sh`. The kit relayer keeps working on its own.
