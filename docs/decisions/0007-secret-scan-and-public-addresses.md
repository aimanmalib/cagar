# 0007 — Secret scan: public addresses are not secrets, and the scan rules stay default

Date: 2026-11-20 · Status: accepted

## Context

`config/cagar.json` lists public EVM addresses (the tUSD8 token, each merchant's capture signer). gitleaks' default
`generic-api-key` rule reads a long high-entropy value next to a name such as `token` or `captureKey` as a secret.
Commit `9bada62` added the file with those names, so every full-history scan reports eight findings there. Git
history is never rewritten, so those findings stay.

A first fix added a `.gitleaks.toml` allowlist. It was withdrawn: the scan rules are the owner's to loosen, and a
path-and-pattern allowlist in the repo is the kind of exception that can hide a real key later.

## Decision

- **No `.gitleaks.toml` and no `.gitleaksignore`.** The gate and the commit hooks run gitleaks with its default rules.
- **Config names that do not look like secrets.** In `config/cagar.json` a network's tUSD8 address is `tusd8` and a
  merchant's capture address is `captureSigner`; the deployment file written by `make deploy-*` uses `tusd8`. New
  commits therefore produce no findings for these addresses. Contract names (`captureKey` in `MerchantRegistry`) are
  unchanged: they are deployed ABI and hold no values.
- **The gate filters by structure, not by place.** `scripts/secret-scan.ts` runs `gitleaks git` over the full history
  and fails on every finding except a `generic-api-key` match whose value is exactly a 20-byte, mixed-case address
  with a valid EIP-55 checksum (`scripts/lib/leaks.ts`, unit-tested). A private key is 32 bytes and never passes; a
  single-case hex value has no checksum and is still reported. No file path or commit is listed, and secret values are
  never printed (the unredacted report lives in a temporary folder that is removed).
- **The host's own scan is separate.** The checks around this repo keep their own gitleaks configuration; recording
  the eight historical findings there as false positives is a request to that tool's maintainers, not a file here.

## Consequences

- The eight historical findings print as "public address, not a secret" in the gate log and do not fail it.
- A 20-byte checksummed value under a secret-looking name would pass the gate. Such a value is an address, which is
  public by definition on an EVM chain.

## How to undo

Restore `gitleaks git --redact --no-banner .` as the gate step and delete `scripts/secret-scan.ts` and
`scripts/lib/leaks.ts`; the gate then fails on commit `9bada62` until the owner records those findings as allowed.
The config renames can stay either way.
