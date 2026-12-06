# 0042 — Release 1.0.0 is tagged at the feature freeze, and the CHANGELOG decides the version

Date: 2026-12-06 · Status: accepted

## Context

Features froze on 2026-12-06 08:00 UTC. The entry is judged on the repository, the live site and the demo film, so a
judge needs one named state of the code that matches them. Until now every workspace package said `0.1.0` (the root
`0.0.0`), the MCP server reported `0.1.0`, and the CHANGELOG had only an Unreleased section, so nothing tied a
version number to a commit.

## Decision

- `CHANGELOG.md` holds the version: the newest `## [x.y.z] - YYYY-MM-DD` heading is the current release, with link
  references to the tag `vx.y.z` and an Unreleased compare link from it.
- Every workspace package (all private; none is published) and the MCP server's `SERVER_VERSION` carry that version.
- `v1.0.0` is an annotated tag on the commit that makes this change, pushed only after the test gate passed on that
  commit in CI (a fresh checkout, not the working folder). The GitHub release attaches the slide deck PDF that is
  committed as `docs/deck.pdf`, with its sha256 in the notes.
- Fixes after the freeze go under Unreleased and become `1.0.1`; a contract fix is a new deployment named in the
  CHANGELOG as before.

## Checks

- `scripts/lib/release.test.ts`: Unreleased sits above at least one dated release; releases are newest first; every
  package named by `pnpm-workspace.yaml`, and the root, is private and carries the newest release's version; the MCP
  server reports it; every release heading and Unreleased have their tag links. Against the previous commit 4 of the 5
  checks fail; setting one package back to `0.1.0` fails the package check.

## Undo

Revert the commit: the packages go back to `0.1.0` and the CHANGELOG to Unreleased only. The tag and the GitHub
release are removed with `git push origin :refs/tags/v1.0.0` and `gh release delete v1.0.0`.
