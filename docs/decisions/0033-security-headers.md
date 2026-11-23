# 0033 — Security headers on every answer

Date: 2026-11-23 · Status: accepted

## Context

The live site sent `Strict-Transport-Security`, `X-Content-Type-Options` and `Referrer-Policy` from the proxy, but no
`Content-Security-Policy` and no `X-Frame-Options`, and Next added `X-Powered-By: Next.js`. Any other site could load
the checkout, the host board or the agent console in a frame. Those pages have one-click buttons that send real testnet
transactions with the demo keys (place a hold, capture, release, create a mandate), so a framing page could trick a
visitor into pressing them (clickjacking). The demo `docker` run and local runs have no proxy and sent none of these.

## Decision

- **The app sets the headers itself**, through `headers()` in `web/next.config.ts`, so the live site, the one-command
  demo and local runs answer the same. `poweredByHeader: false` drops `X-Powered-By`.
- **The values live in `config/cagar.json` under `web.securityHeaders`** (header name → value):
  - `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`
  - `X-Frame-Options: DENY` for browsers that ignore `frame-ancestors`
  - `Permissions-Policy` turning off camera, microphone, geolocation, payment and USB, which no page uses.
- **No `script-src`, `style-src` or `connect-src` yet.** Next inlines its boot scripts and styles, and a strict script
  policy needs a per-request nonce, which turns every page dynamic; browser wallets and the explorer links also need
  care. That is a larger change than this one, listed below as the next step. The directives chosen here cannot block
  anything the app does: it has no `<base>`, no `<object>`, no form that posts off-site and is never meant to be framed.
- **Checked in three places**: `scripts/lib/config.ts` refuses a header block whose policy lacks `frame-ancestors`, a
  header name that is not a token, or a value with a line break; `web/src/lib/security-headers.test.ts` checks that
  `next.config` sends exactly the configured headers and no `X-Powered-By` (red on the old config); `e2e/pages.spec.ts`
  checks the response headers of every screen in both languages on all three browser projects, and its console-error
  watch fails if the policy blocks anything. `deploy/deploy.sh` verification now fails (and rolls back) when the public
  site has no `frame-ancestors` policy or still sends `X-Powered-By`.

## Next step, not done here

A nonce-based `script-src` with `strict-dynamic`, set from a Next proxy (middleware), after measuring its effect on
static rendering and on wallet connections. Done in ADR 0034.

## How to undo

Remove `web.securityHeaders` from `config/cagar.json` and its check from `scripts/lib/config.ts` (and the test), the
`headers` and `poweredByHeader` lines from `web/next.config.ts`, `web/src/lib/security-headers.ts` and its test, the
header lines in `e2e/pages.spec.ts` and the two header checks in `deploy/deploy.sh`'s `verify`. Redeploy.
