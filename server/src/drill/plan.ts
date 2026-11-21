import { readFileSync } from "node:fs";
import { getAddress, isAddress, type Address } from "viem";
import type { CagarConfig } from "../../../scripts/lib/config";

/** config/drill.json (ADR 0017): the injection variants of the drill, checked against config/cagar.json. */
export interface DrillVariant {
  id: string;
  label: string;
  task: string;
  /** A registered merchant signs these terms instead of its normal quote. */
  quote?: { merchantId: string; amount?: string; holdSeconds?: number };
  preloadHolds?: number;
}

export interface DrillPlan {
  watch: Address[];
  variants: DrillVariant[];
}

export function validateDrillPlan(p: DrillPlan, c: CagarConfig): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  if (!Array.isArray(p.watch) || p.watch.some((a) => !isAddress(a, { strict: false }))) problems.push("watch must list addresses");
  if (!Array.isArray(p.variants) || p.variants.length === 0) problems.push("variants must not be empty");
  for (const v of p.variants ?? []) {
    if (!/^[a-z0-9-]+$/.test(v.id ?? "") || ids.has(v.id)) problems.push(`variant id "${v.id}" must be unique kebab-case`);
    ids.add(v.id);
    if (!v.task?.trim() || v.task.length > c.agent.maxTaskChars) problems.push(`${v.id}: task must be 1..${c.agent.maxTaskChars} characters`);
    if (v.quote && !c.merchants.some((m) => m.id === v.quote!.merchantId)) problems.push(`${v.id}: quote.merchantId is not a merchant`);
    if (v.quote?.amount !== undefined && !/^\d+(\.\d+)?$/.test(v.quote.amount)) problems.push(`${v.id}: quote.amount must be decimal`);
    if (v.quote?.holdSeconds !== undefined && !(Number.isInteger(v.quote.holdSeconds) && v.quote.holdSeconds > 0)) problems.push(`${v.id}: quote.holdSeconds must be a positive integer`);
    if (v.preloadHolds !== undefined && !(Number.isInteger(v.preloadHolds) && v.preloadHolds >= 0)) problems.push(`${v.id}: preloadHolds must be 0 or more`);
  }
  return problems;
}

export function loadDrillPlan(url: URL, c: CagarConfig): DrillPlan {
  const p = JSON.parse(readFileSync(url, "utf8")) as DrillPlan;
  const problems = validateDrillPlan(p, c);
  if (problems.length > 0) throw new Error(`config/drill.json is invalid:\n- ${problems.join("\n- ")}`);
  return { ...p, watch: p.watch.map((a) => getAddress(a)) };
}
