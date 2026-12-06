import { parseEther, parseUnits, type Address } from "viem";
import type { CagarConfig } from "./config";

/**
 * Balances the live demo depends on (ADR 0044). Pure: the thresholds come from config/cagar.json `balanceWatch`,
 * the balances from the caller. scripts/balances.ts reads the chain and prints what is low; scripts/topup-gas.ts
 * tops up capture keys from the relayer.
 */

export interface BalanceWatchConfig {
  /** tQDAY. Below this the relayer cannot pay for guests' holds and agents' calls much longer. */
  relayerGasBelow: string;
  /** tQDAY. A demo merchant's capture key below this gets topped up to captureGasTarget. */
  captureGasBelow: string;
  captureGasTarget: string;
  /** tUSD8. Below this the demo guest cannot place a hold, even after recycling. */
  guestTokenBelow: string;
  /** tUSD8. Below this the demo owner's mandate cannot back an agent hold. */
  ownerTokenBelow: string;
}

export type Asset = "gas" | "token";

export interface Watched {
  /** Stable id, used by the monitor to warn once per low balance. */
  id: string;
  label: string;
  address: Address;
  asset: Asset;
  below: bigint;
}

export function watchConfig(c: CagarConfig): BalanceWatchConfig {
  return (c as CagarConfig & { balanceWatch: BalanceWatchConfig }).balanceWatch;
}

/** Problems with `balanceWatch` (empty = valid). Gas amounts are tQDAY (18 decimals), token amounts tUSD8. */
export function balanceWatchProblems(c: CagarConfig): string[] {
  const w = watchConfig(c);
  if (!w || typeof w !== "object") return ["balanceWatch is missing"];
  const problems: string[] = [];
  const decimal = (key: keyof BalanceWatchConfig) => {
    const v = w[key];
    if (typeof v !== "string" || !/^\d+(\.\d+)?$/.test(v) || Number(v) <= 0) problems.push(`balanceWatch.${key} must be a decimal string above 0`);
  };
  (["relayerGasBelow", "captureGasBelow", "captureGasTarget", "guestTokenBelow", "ownerTokenBelow"] as const).forEach(decimal);
  if (problems.length === 0 && parseEther(w.captureGasTarget) < parseEther(w.captureGasBelow)) {
    problems.push("balanceWatch.captureGasTarget must not be below captureGasBelow");
  }
  return problems;
}

/** What to read on address set `set`: the relayer's and each demo capture key's gas, the demo guest's and owner's tUSD8. */
export function watchList(c: CagarConfig, set: "aevum" | "local"): Watched[] {
  const w = watchConfig(c);
  const token = (v: string) => parseUnits(v, c.token.decimals);
  return [
    { id: "relayer-gas", label: "relayer", address: c.accounts.relayer[set], asset: "gas", below: parseEther(w.relayerGasBelow) },
    ...c.merchants
      .filter((m) => m.demo)
      .map((m) => ({
        id: `capture-gas-${m.id}`,
        label: `${m.displayName} capture key`,
        address: m[set].captureSigner,
        asset: "gas" as const,
        below: parseEther(w.captureGasBelow),
      })),
    { id: "guest-token", label: "demo guest", address: c.accounts.demoGuest[set], asset: "token", below: token(w.guestTokenBelow) },
    { id: "owner-token", label: "demo owner", address: c.accounts.demoOwner[set], asset: "token", below: token(w.ownerTokenBelow) },
  ];
}

/** The watched balances strictly below their threshold, in list order. */
export function lowBalances<T extends Watched>(readings: (T & { balance: bigint })[]): (T & { balance: bigint })[] {
  return readings.filter((r) => r.balance < r.below);
}

export interface GasTopUp {
  id: string;
  to: Address;
  amount: bigint;
}

/**
 * Capture keys below `below` get `target - balance`, in list order, while the relayer stays at or above `floor`
 * after each transfer and its gas `fee`. A key that would take the relayer under the floor is skipped, not part-paid.
 */
export function planGasTopUp(
  keys: { id: string; address: Address; balance: bigint }[],
  relayer: bigint,
  below: bigint,
  target: bigint,
  floor: bigint,
  fee: bigint,
): { transfers: GasTopUp[]; skipped: string[] } {
  if (target < below) throw new Error("gas target is below the threshold");
  let left = relayer;
  const transfers: GasTopUp[] = [];
  const skipped: string[] = [];
  for (const k of keys) {
    if (k.balance >= below) continue;
    const amount = target - k.balance;
    if (left - amount - fee < floor) {
      skipped.push(k.id);
      continue;
    }
    transfers.push({ id: k.id, to: k.address, amount });
    left -= amount + fee;
  }
  return { transfers, skipped };
}

/** One tab-separated line per low balance for deploy/monitor.sh: `low <id> <message>`. */
export function lowLine(r: Watched & { balance: bigint }, fmt: (asset: Asset, v: bigint) => string): string {
  const unit = r.asset === "gas" ? "tQDAY" : "tUSD8";
  return `low\t${r.id}\t${r.label} ${r.address} holds ${fmt(r.asset, r.balance)} ${unit}, below ${fmt(r.asset, r.below)} ${unit}`;
}
