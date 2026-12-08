# 0053 — Explorer source verification read live on the home page, and a tighter home page

Date: 2026-12-08 · Status: accepted

Supersedes: ADR 0049, only where it puts the demo section straight after the hero.

## Context

The three contracts are not yet source-verified on the Aevum explorer: verification follows once the repository is
public (ADR 0046). The home page cannot be redeployed after the deployment freeze, so a badge typed into the
page would keep saying "not verified" after the explorer says otherwise. Reviewers of the home page also asked for the
problem before the demo, step pictures that do not show an empty box while scrolling, shorter reference sections, and a
brand mark in the hero that is not only the logo.

## Decision

- **Badge read live, on the server.** `GET /api/status` gains `sources: { holdVault, mandateBook, merchantRegistry }`.
  The server asks the explorer `GET /api/v2/smart-contracts/<address>` for each contract and reports `true` only when
  the answer has `is_verified: true`. A failure, an error status or no answer within `web.sourceCheckTimeoutMs` is
  `false`. One answer is shared by every visitor for `web.sourceCheckSeconds` (600), so the explorer sees at most three
  requests per interval. `sources` is `null` on networks without an explorer (anvil, fork).
- **What the page shows.** "Under the hood" puts a badge next to each contract: "Source verified", linking to the
  explorer's contract tab, when `true`; otherwise "Bytecode matches source", which `scripts/verify-explorer.sh --check`
  shows for all three. The badge changes by itself, without a deploy.
- **Home page order and density.** The problem and the hold drawn to scale now come before "Try it yourself". The three
  step pictures load eagerly. "Under the hood" and "What it does not do yet" use less vertical space (tighter rows,
  less padding, limits in two columns from 1100 px). Content is unchanged.
- **Hero motif.** The hero stage carries one hold drawn as a bar in the slip's colours (charged, then the hatched part
  that returns). It is a static CSS pseudo-element: no blur, no backdrop filter, no animation.

## How to undo

Remove `sources` from `statusFromEnv` (server/src/web.ts) and the badge block in `UnderTheHood.tsx`; the two config
values can then go. The order and density changes are CSS and one move in `web/src/app/page.tsx`; reverting the commit
restores them. Rollback of the live site: `bash deploy/deploy.sh --rollback`.
