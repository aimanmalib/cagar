import { decodeFunctionData, parseUnits, type Abi, type Hex } from "viem";
import type { CagarConfig } from "./config";

/**
 * Pure helpers for the PRD §2 measurements (ADR 0026): gas per function on Aevum (H4) and the live timing runs for
 * the judge path (H5) and the keeper (H6). No network here, so the numbers' arithmetic is unit tested.
 */

export interface MeasureConfig {
  baseUrl: string;
  merchant: string;
  runs: number;
  amount: string;
  holdSeconds: number;
  spacingSeconds: number;
  pollMs: number;
  visibleTimeoutSeconds: number;
  releaseTimeoutSeconds: number;
}

/** Read and check the `measure` block of config/cagar.json. Throws with every problem at once. */
export function measureConfig(c: CagarConfig): MeasureConfig {
  const m = (c as unknown as { measure?: Partial<MeasureConfig> }).measure;
  if (!m) throw new Error("config/cagar.json has no measure block");
  const problems: string[] = [];
  if (typeof m.baseUrl !== "string" || !/^https?:\/\/[^/]+$/.test(m.baseUrl)) problems.push("measure.baseUrl must be an origin without a path");
  if (!c.merchants.some((x) => x.id === m.merchant)) problems.push("measure.merchant must be a merchant id");
  if (typeof m.amount !== "string" || !/^\d+(\.\d+)?$/.test(m.amount) || parseUnits(m.amount, c.token.decimals) <= 0n) {
    problems.push("measure.amount must be a decimal string above 0");
  }
  for (const k of ["runs", "holdSeconds", "spacingSeconds", "pollMs", "visibleTimeoutSeconds", "releaseTimeoutSeconds"] as const) {
    if (!Number.isInteger(m[k]) || (m[k] as number) <= 0) problems.push(`measure.${k} must be a positive integer`);
  }
  if (problems.length > 0) throw new Error(`config/cagar.json is invalid:\n- ${problems.join("\n- ")}`);
  return m as MeasureConfig;
}

/** Median of a non-empty list (mean of the two middle values for an even count). */
export function median(xs: readonly number[]): number {
  if (xs.length === 0) throw new Error("median of an empty list");
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export interface Spread {
  n: number;
  min: number;
  median: number;
  max: number;
}

export function spread(xs: readonly number[]): Spread {
  return { n: xs.length, min: Math.min(...xs), median: median(xs), max: Math.max(...xs) };
}

/** Name of the contract function a transaction called, from its input; null when no ABI knows the selector. */
export function functionOf(abis: readonly { contract: string; abi: Abi }[], input: Hex): string | null {
  for (const { contract, abi } of abis) {
    try {
      return `${contract}.${decodeFunctionData({ abi, data: input }).functionName}`;
    } catch {
      // not this contract's function
    }
  }
  return null;
}

export interface GasRow {
  fn: string;
  gasUsed: number;
  ok: boolean;
}

/** Gas per function over successful transactions only; failed ones are counted apart (their gas is not a cost guide). */
export function gasByFunction(rows: readonly GasRow[]): { fn: string; gas: Spread; failed: number }[] {
  const names = [...new Set(rows.map((r) => r.fn))].sort();
  return names.flatMap((fn) => {
    const ok = rows.filter((r) => r.fn === fn && r.ok).map((r) => r.gasUsed);
    const failed = rows.filter((r) => r.fn === fn && !r.ok).length;
    return ok.length === 0 ? [] : [{ fn, gas: spread(ok), failed }];
  });
}

export interface TimingRun {
  holdId: Hex;
  /** ms from sending the relay request to the hold showing in the app's indexed view (/api/holds/<id>). */
  visibleMs: number;
  /** ms from sending the relay request to the relayer's answer with the tx hash. */
  relayedMs: number;
  /** s from the hold's expiry to the block of the keeper's releaseExpired. */
  releaseLateSeconds: number;
}

/** H5 (visible ≤ 10 s, median) and H6 (each release ≤ 120 s after expiry) from the live runs. */
export function timingVerdict(runs: readonly TimingRun[], visibleTargetMs: number, releaseTargetSeconds: number) {
  const visible = spread(runs.map((r) => r.visibleMs));
  const relayed = spread(runs.map((r) => r.relayedMs));
  const late = spread(runs.map((r) => r.releaseLateSeconds));
  return {
    visible,
    relayed,
    releaseLate: late,
    visibleOk: visible.median <= visibleTargetMs,
    releaseOk: late.max <= releaseTargetSeconds,
  };
}
