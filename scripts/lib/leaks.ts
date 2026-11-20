import { getAddress } from "viem";

/** The fields of a gitleaks JSON report entry that the gate reads. */
export interface Finding {
  RuleID: string;
  File: string;
  StartLine: number;
  Commit: string;
  Secret: string;
}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * True only for a public EVM address that the generic-api-key rule mistook for a secret: exactly 20 bytes, mixed case,
 * and a valid EIP-55 checksum. A private key is 32 bytes and never matches; an all-lower or all-upper value carries no
 * checksum and is still reported. ADR 0007.
 */
export function isPublicAddress(f: Finding): boolean {
  if (f.RuleID !== "generic-api-key" || !ADDRESS.test(f.Secret)) return false;
  const hex = f.Secret.slice(2);
  if (hex === hex.toLowerCase() || hex === hex.toUpperCase()) return false;
  try {
    return getAddress(f.Secret) === f.Secret;
  } catch {
    return false;
  }
}

/** Splits findings into the ones that fail the gate and the public addresses that are let through. */
export function triage(findings: Finding[]): { leaks: Finding[]; addresses: Finding[] } {
  const leaks: Finding[] = [];
  const addresses: Finding[] = [];
  for (const f of findings) (isPublicAddress(f) ? addresses : leaks).push(f);
  return { leaks, addresses };
}

/** One report line without the secret value. */
export function describe(f: Finding): string {
  return `${f.RuleID} ${f.File}:${f.StartLine} commit ${f.Commit.slice(0, 12)}`;
}
