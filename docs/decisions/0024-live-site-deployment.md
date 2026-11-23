# 0024 — Live site deployment

Date: 2026-11-23 · Status: accepted

## Context

Judges open a hosted demo first. The contracts are on Aevum testnet (ADR 0023); the app, its relayer, indexer and
keeper (ADRs 0008, 0009) and the booking agent (ADR 0015) must run somewhere public, read the pinned addresses, and
keep working between visits: the keeper must release expired holds even when no one has the page open. The host
runs many projects behind one Traefik proxy on a shared Docker network, behind a CDN that rewrites HTML unless told
`no-transform` and caches `.css`/`.js` for hours. The repository stays private until submission, so the site must
not be indexed yet. The demo image (`Dockerfile`, ADR 0019) is unsuitable: it carries Foundry and starts a fork.

## Decision

- **A separate production image, `deploy/Dockerfile`**: build stage installs the workspace and runs `next build`
  with `NEXT_PUBLIC_NETWORKS=aevum`; the run stage copies the result without `contracts/` and runs `next start`
  as the unprivileged `node` user on a read-only file system. The image sets `CAGAR_NETWORK=aevum`, the config path,
  `CAGAR_WORKER=on` and the database paths. Dev dependencies stay in the image (about 1 GB of `node_modules`):
  a slimmer standalone build would change how the demo and the browser suite start Next, for no judge-visible gain.
- **One container, `cagar`** (`deploy/compose.yaml`), no published port, on the proxy network. Service and
  container names carry the project name because compose names become network-wide aliases there. The indexer
  database, the agent run database and the keeper's alert file live in `state/live` (ignored by git).
- **Least key exposure**: compose reads the repository's `.env` only to fill the eleven key names the app signs
  with (relayer, demo guest, demo owner, agent, each merchant's capture and quote key, the model key). Merchant
  payout keys and the deployer keystore never enter the container. `scripts/lib/deploy-files.test.ts` keeps that
  list equal to what `config/cagar.json` asks for.
- **Route `deploy/traefik.yaml.tmpl`** on its own routers: HTTPS redirect, `compress`, `X-Robots-Tag` from
  `deploy/hos.env` (`noindex, nofollow` while private), and `Cache-Control: no-store, no-transform` on pages and API
  answers, which show live chain state. `/_next/static/` keeps Next's long-lived caching: those names carry a
  content hash. No service worker.
- **`deploy/deploy.sh`**: builds HEAD from a clean `git archive`, refuses a dirty tree or less than `MIN_FREE_GB` free,
  holds the previous image in a stopped `cagar-undur` container, installs the route, then checks the public URL
  with retries: `/api/status` reports the RPC up, the judge pages answer 200, the robots and cache headers are set,
  HTML is compressed, `/sw.js` is 404. A failed check rolls back. The checks only read; they send no transaction.
  `--rollback`, `--status` and `--verify` are the other modes.
- **Alerts**: the keeper's alert command in the container (`deploy/alert-file.sh`) appends to `state/live/alerts.log`;
  `deploy/monitor.sh`, run by the host's cron every five minutes, forwards new lines and warns once after
  `MONITOR_FAILS` failed status checks in a row (no answer, RPC down, indexer behind), then once on recovery.

## Consequences

- The live site and the local demo share the app code and config but not the image; a change to how Next starts
  must be made in both Dockerfiles.
- The keeper, indexer and relayer limits are per process. The site runs one container, so the limits hold.
- Moving the site to another host means filling `deploy/hos.env` from `deploy/hos.env.example`, a `.env` with the
  keys, a DNS record, and a cron line for `deploy/monitor.sh`.
- When the repository becomes public, set `CAGAR_ROBOTS=all` in `deploy/hos.env` and run `deploy/deploy.sh`.

## How to undo

`deploy/deploy.sh --rollback` returns the previous image. To take the site down: `docker rm -f cagar cagar-undur`,
remove `cagar.yaml` from the proxy's dynamic configuration folder and the cron line; the chain state is unaffected.
