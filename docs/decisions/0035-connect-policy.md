# 0035 — connect-src on pages

Date: 2026-11-23 · Status: accepted

## Context

ADR 0034 stops injected markup from starting its own inline script, but the pages still had no `connect-src`: any
script that did run (a future bug in a dependency, an allowed script turned hostile) could `fetch` page data (an agent
transcript, a host's open holds, a typed-data request about to be signed) to any host. ADR 0034 left `connect-src` out
because the checkout talks to several parties.

Who the browser actually talks to:

- **This server**: `/api/*` (relayer, status, holds, activity, agent runs) and the Next router.
- **The chain RPC**: wagmi has an `http()` transport for every offered network, which uses the chain's default RPC URL.
  The pages read chain state through `/api/*` today, but the transport stays available to wallet code.
- **Browser wallets**: extension wallets inject their provider from the extension and send their own RPC requests; a
  page policy does not govern them.
- **WalletConnect**: only when `NEXT_PUBLIC_WC_PROJECT_ID` is set, which no Cagar build does. Its relay and API hosts
  are not pinned here and were not tested.

## Decision

- **`web.connectPolicy`** in `config/cagar.json` is `connect-src 'self' {rpc}`. `web/src/proxy.ts` replaces `{rpc}` with
  the distinct origins of the default RPC URLs of the networks the build offers (`NEXT_PUBLIC_NETWORKS`; the hosted
  site offers Aevum testnet only) and appends the directive to the page policy of ADR 0034.
- **WalletConnect builds send no `connect-src`**, so that untested configuration behaves as before instead of breaking
  the QR flow.
- `scripts/lib/config.ts` refuses a policy that is not one `connect-src` directive, lacks `'self'` or `{rpc}`, or allows
  any host (`*`) or a whole scheme (`https:`, `wss:`, `data:`, `blob:`).
- No dev extra: `next dev`'s hot-reload socket is same-origin and `'self'` covers it.
- API answers, build assets and icons keep the base policy, as in ADR 0034.

## Checks

- `web/src/proxy.test.ts`: the page policy ends with `connect-src 'self'` and the Aevum RPC origin; `rpcOrigins` takes
  origins and drops duplicates. Red before this change (no `connect-src` in the proxy).
- `scripts/lib/config.test.ts`: the policy checks above.
- `e2e/pages.spec.ts`: on every screen, both languages, Chromium 1440, WebKit iPhone 13 and Chromium 320, the answer's
  policy equals base + `script-src` + `connect-src` with origins only, and the console-error watch fails if the policy
  blocks a request. `e2e/guest.spec.ts` runs the full guest checkout under the policy.
- `deploy/deploy.sh` verification fails (and rolls back) when `/` has no `connect-src 'self' https://…`.

## How to undo

Remove `web.connectPolicy` from `config/cagar.json` and its check in `scripts/lib/config.ts` with its test; drop the
`rpc` argument and `rpcOrigins` from `web/src/lib/csp.ts` and `web/src/proxy.ts`; restore the ADR 0034 policy check in
`web/src/proxy.test.ts` and `e2e/pages.spec.ts`; drop the `connect-src` line in `deploy/deploy.sh`'s `verify`.
Redeploy. Pages then go back to the ADR 0034 policy.
