# 0044 — Host cron keeps the demo funded; the monitor watches the balances it needs

Date: 2026-12-06 · Status: accepted

Extends: ADR 0020 (recycling), ADR 0023 (gas for other roles), ADR 0024 (live site monitor).

## Context

The live demo depends on balances nobody was watching. On 6 December the demo guest held 1.15 tUSD8, below
`recycle.guestBelow` (2.00): `scripts/recycle.ts` existed but only ran by hand. Two of the three demo capture keys
(Bukit Kabus, Laguna Stay) held 0 tQDAY, so a host pressing Capture for them would fail. `deploy/monitor.sh` only
checked `/api/status`, which reports the relayer's gas but not the guest's tUSD8 or a capture key's gas. Recycling
cannot move into the keeper inside the container: it signs with the merchants' payout keys, which stay on the host
on purpose (ADR 0024, `scripts/lib/deploy-files.test.ts`).

## Decision

- **`deploy/recycle-cron.sh`**, a host cron job at minutes 7 and 37 of each hour, runs `scripts/recycle.ts` and
  then the new `scripts/topup-gas.ts` against Aevum with the repo `.env`. It calls the workspace's `tsx` directly
  with `NODE_DIR` from `deploy/hos.env` at the front of PATH: cron's PATH is `/usr/bin:/bin` and its node is older
  than 22, and pnpm is not on that PATH. It refuses a node below 22, holds `flock` on `state/live/recycle.lock`,
  appends one summary line per run to `state/live/recycle.log`, keeps each script's JSON result and errors in
  `state/live/`, and warns once through `NOTIFY_CMD` while runs fail.
- **`scripts/topup-gas.ts`** tops a demo capture key below `balanceWatch.captureGasBelow` up to `captureGasTarget`
  from the relayer, with legacy transfers, and skips a key rather than take the relayer below `relayerGasBelow`
  (counting the transfer's fee). This makes ADR 0023's "gas when a role is about to act" automatic for the one role
  that acts during judging without the relayer.
- **`scripts/balances.ts`** reads the relayer's and each demo capture key's tQDAY and the demo guest's and demo
  owner's tUSD8 and prints one `low <id> <message>` line per balance below its `balanceWatch` threshold.
  `deploy/monitor.sh` runs it when `NODE_DIR` is set and sends one warning per newly low balance and one note when
  all are fine again; the ids already warned about are kept in `state/deploy/monitor.state`.
- All amounts live in `config/cagar.json` under `balanceWatch`; the scripts hold no amounts. `guestTokenBelow` is one
  guest hold (`guestHold.amount`), `ownerTokenBelow` one agent hold (`demoMandate.maxPerHold`). The plan amended the
  monitor's notify variable name to `CAGAR_NOTIFY_CMD`; the existing `NOTIFY_CMD` in `deploy/hos.env` is kept so the
  uptime warnings and the balance warnings go through one setting.
- Nothing moves while balances are above their thresholds (PRD D15): recycling and top-ups are setup for the demo,
  not traffic.

## Checks

- `scripts/lib/balance-watch.test.ts`: the watch list and thresholds come from config; only balances strictly below
  a threshold are reported; top-ups reach the target, never take the relayer under the floor and skip rather than
  part-pay; invalid `balanceWatch` blocks are refused.
- `scripts/lib/host-cron.test.ts` runs both shell scripts in a throwaway layout with cron's bare PATH and fake
  curl, node and tsx: one warning per low balance, silence while it stays low, one recovery note, a warning when the
  check cannot run; the cron job's two calls and summary, refusal of node 18, one warning per failing streak, and
  the lock. The three monitor cases fail against the previous `monitor.sh`.
- The gate (on anvil) runs the top-up at the config thresholds (it funds exactly the one capture key anvil leaves
  empty), runs it again (nothing sent) and runs the balance watch with thresholds forced above every balance.
- Live results are in `docs/TEST-RESULTS.md` "Demo funding cron and balance watch".

## Undo

Remove the `# cagar recycle` line from the host crontab and `NODE_DIR` from `deploy/hos.env` (the monitor then skips
the balance watch), or revert the commit. Recycling and top-ups can still be run by hand with
`pnpm --filter @cagar/scripts recycle|topup-gas --network aevum`.
