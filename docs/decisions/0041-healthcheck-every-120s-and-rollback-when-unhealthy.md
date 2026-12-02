# 0041 — The healthcheck runs every 120 s with http.get, and a deploy that is not healthy in 60 s rolls back

Date: 2026-12-02 · Status: accepted

## Context

The container's healthcheck (ADR 0024) started a Node process every 30 s that called `fetch` on `/api/status`.
On the shared host that probe was most of the container's idle CPU. The host's policy for web containers asks for
one probe every 120 s, at most 3 retries (so a dead site is marked unhealthy within 6 minutes), a start period of at
least 30 s and a start interval of at most 3 s, so a deploy still finds out quickly whether the new container is up.

`deploy/deploy.sh` waited up to 120 s (40 × 3 s) for `healthy` and then went on to the public checks whether or not
the container was healthy. `--rollback` ran the previous image with the current `compose.yaml`, so a rollback kept the
new healthcheck settings.

## Decision

- `deploy/compose.yaml`, cagar service only: the probe is `require('http').get(...)` with a 2xx test (the same
  meaning as `fetch`'s `r.ok`), which took about 40 % less CPU time per run than `fetch` on the host (0.07 s against 0.12 s); `interval: 120s`,
  `timeout: 10s`, `start_period: 60s`, `start_interval: 2s`, `retries: 3`. Start period and start interval change
  together: without `start_interval` the first probe would come 120 s after start.
- `deploy/wait-healthy.sh <container> <max_s>` polls the health status every `WAIT_STEP_S` seconds (2 by default)
  and prints `healthy after <n> s` (exit 0) or `not healthy after <n> s (<state>)` (exit 1). It gives up at once on
  `unhealthy`, a stopped container or a missing one.
- `deploy.sh` waits `HEALTH_WAIT_S` seconds (60 by default; can be set in `deploy/hos.env`). When a new deploy is
  not healthy in time and a previous image exists, it rolls back at once, before it holds the previous image or
  checks the public site. A rollback that is not healthy stops with exit 1; it never rolls back again.
- `--rollback` takes `deploy/compose.yaml` from the commit the previous image was built from (image tags start with
  the short SHA) and runs it with `--project-directory deploy`, so the healthcheck and every other setting come back
  with the image and `../state/live` still points at the same data. If that commit is not in the repository, it
  warns and uses the current file.
- Every run adds one line to `state/deploy/HISTORY.log` (not tracked):
  `<UTC time> <deploy|rollback> <tag> healthy_s=<seconds|-> <ok|rollback|failed>`. This is the record of how long
  each new container took to become healthy.

## Checks

- `scripts/lib/deploy-health.test.ts` runs `wait-healthy.sh` and `deploy.sh` against a fake `docker` and `git` on
  PATH: healthy on the third poll exits 0 after three polls; still starting at the limit, unhealthy, stopped or
  missing exits 1; a deploy whose container is unhealthy rolls back once with the previous commit's compose file,
  never reaches the rollback holder or the public checks, and logs `rollback` then `failed`; an unknown previous
  commit rolls back with the current file and a warning.
- `scripts/lib/deploy-files.test.ts`: the probe uses `http.get` and not `fetch`; interval 120 s, retries 1–3, start
  period ≥ 30 s, start interval in (0, 3] s; `deploy.sh` calls `wait-healthy.sh` with `HEALTH_WAIT_S` (default 60),
  rolls back before the holder and the public checks, takes the compose file from git, and has no `down`,
  `--remove-orphans`, `docker volume` or `prune`.
- Each check was seen to fail on purpose: `wait-healthy.sh` that always exits 0, `start_interval: 5s`, the unhealthy
  rollback replaced by `exit 1`, and the compose file not read from git.

## Results

First deploy with these settings, 2026-12-02, image `e002862-202612020245` (built from a clean `git archive`):

- Healthy **4 s** after the new container started (`HISTORY.log`: `deploy e002862-202612020245 healthy_s=4 ok`),
  well inside the 60 s limit; no rollback. The public checks passed on the first try and `--verify` exits 0.
- The running container reports interval 120 s, timeout 10 s, start period 60 s, start interval 2 s, retries 3, and
  the `http.get` probe; status `healthy`. The previous image (`a24c0a7`, 30 s `fetch` probe) is held for `--rollback`.
- CPU of the container over a 300 s window, sampled from its cgroup, before (old probe) and 3 minutes after the deploy
  (new probe), with the share that falls in the probe spikes:

  | | Probe | Container CPU in 300 s | In probe spikes | Spikes | Per probe | Cores |
  |---|---|---|---|---|---|---|
  | Before | `fetch`, every 30 s | 2.84 s | 1.75 s (62 %) | 11 | ≈ 0.16 s | 0.006 |
  | After | `http.get`, every 120 s | 1.88 s | 0.52 s (28 %) | 4 | ≈ 0.13 s | 0.002 |

  The healthcheck's share fell by 70 % (1.75 → 0.52 CPU-seconds per 300 s). Spikes are counted from the samples, so
  a window can catch one that is not a probe; the per-probe figure is an estimate.

## Undo

Revert the commit and deploy: the 30 s `fetch` probe comes back, and `deploy.sh` waits 120 s without rolling back on
an unhealthy container. To undo only on the live site, `deploy/deploy.sh --rollback` now also restores the previous
commit's healthcheck.
