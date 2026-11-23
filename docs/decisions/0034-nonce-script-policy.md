# 0034 — Nonce script policy on pages

Date: 2026-11-23 · Status: accepted

## Context

ADR 0033 added a `Content-Security-Policy` that stops other sites from framing the pages, but set no `script-src`. A
markup injection bug in any page (a merchant name, an agent transcript, a query value rendered without escaping) could
then run its own inline script with the page's origin, and the pages hold one-click buttons that send testnet
transactions with the demo keys. ADR 0033 named a nonce `script-src` as the next step.

Every page is already rendered per request: the root layout reads the language cookie and the request host. A nonce
therefore costs no static rendering.

## Decision

- **`web/src/proxy.ts`** (the Next 16 name for middleware) runs for page requests. It makes a 128-bit random nonce, builds
  the page policy = the base `Content-Security-Policy` from `web.securityHeaders` plus `web.scriptPolicy` with the nonce
  in place of `{nonce}`, and puts it on both the request (Next reads the nonce from there and adds it to its own inline
  scripts) and the answer. The answer carries one policy: the proxy's value replaces the one from `next.config`.
- **`web.scriptPolicy`** in `config/cagar.json` is `script-src 'self' 'nonce-{nonce}' 'strict-dynamic'`.
  `'strict-dynamic'` lets the nonced Next boot script load its chunks; `'self'` only matters to browsers that predate
  `'strict-dynamic'`. `web.scriptPolicyDevExtra` (`'unsafe-eval'`) is appended only under `next dev`, which needs eval.
  `scripts/lib/config.ts` refuses a policy that is not a single `script-src` directive, lacks `'nonce-{nonce}'`, or
  allows `'unsafe-inline'` or `'unsafe-eval'`.
- **Not matched**: `/api/*`, `/_next/static`, `/_next/image`, the icon files and router prefetches. They carry no HTML
  and keep the base policy from `next.config`.
- **No `style-src` or `connect-src`.** Next and the fonts inline styles, and the checkout talks to the configured RPC,
  the relayer and browser wallets; restricting those is a separate change with its own risk. (`connect-src` was added
  later by ADR 0035.)
- **Browser wallets** are not affected: extension wallets inject their provider from the extension, which a page policy
  does not govern.

## Checks

- `web/src/proxy.test.ts`: the page policy is the base policy plus the configured `script-src`; the same policy goes on
  the request Next renders with and on the answer; the nonce is 128 bits and new per request; API, build assets and
  icons are not matched. Red before this change (no proxy).
- `scripts/lib/config.test.ts`: the policy checks above.
- `e2e/pages.spec.ts`: on every screen, both languages, Chromium 1440, WebKit iPhone 13 and Chromium 320, the answer's
  policy equals base + configured `script-src` with a non-empty nonce, every `<script>` tag in the HTML carries that
  nonce, and the console-error watch fails if the policy blocks anything.
- `deploy/deploy.sh` verification fails (and rolls back) when `/` has no nonce `script-src`.

## How to undo

Delete `web/src/proxy.ts`, `web/src/proxy.test.ts` and `web/src/lib/csp.ts`; remove `web.scriptPolicy` and
`web.scriptPolicyDevExtra` from `config/cagar.json` with their check in `scripts/lib/config.ts` and its test; restore the
exact-policy header check in `e2e/pages.spec.ts`; drop the `script-src` line in `deploy/deploy.sh`'s `verify`. Redeploy.
Pages then go back to the ADR 0033 policy.
