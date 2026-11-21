/** Small display helpers shared by the pages. Amounts stay decimal strings end to end (6-decimal token). */

/** Sum of decimal strings, exact to `decimals` places. */
export function addAmounts(values: string[], decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const units = values.reduce((sum, v) => sum + toUnits(v, decimals), 0n);
  return fromUnits(units, decimals, scale);
}

/** a − b for decimal strings (never below 0). */
export function subAmounts(a: string, b: string, decimals: number): string {
  const d = toUnits(a, decimals) - toUnits(b, decimals);
  return fromUnits(d > 0n ? d : 0n, decimals, 10n ** BigInt(decimals));
}

/** b / a as a fraction between 0 and 1. */
export function share(part: string, whole: string, decimals: number): number {
  const w = toUnits(whole, decimals);
  return w === 0n ? 0 : Number((toUnits(part, decimals) * 10_000n) / w) / 10_000;
}

function toUnits(v: string, decimals: number): bigint {
  const [whole = "0", frac = ""] = v.split(".");
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** At least two decimals, trailing zeros beyond that trimmed: 0.35, 1.00, 0.125. */
function fromUnits(units: bigint, decimals: number, scale: bigint): string {
  const frac = (units % scale).toString().padStart(decimals, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${units / scale}.${frac}`;
}

/** Base units (decimal string or bigint) as a display amount: "1000000" → "1.00". */
export function formatUnits(units: string | bigint, decimals: number): string {
  return fromUnits(BigInt(units), decimals, 10n ** BigInt(decimals));
}

/** Display amount to base units: "0.15" → 150000n. */
export function parseAmount(v: string, decimals: number): bigint {
  return toUnits(v, decimals);
}

/** Wall-clock time of a unix timestamp in the visitor's time zone, 24-hour: "14:05". */
export function clockTime(unixSeconds: number, lang: string): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString(lang === "ms" ? "ms-MY" : "en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** 0x1234…cdef */
export function short(hex: string, keep = 4): string {
  return hex.length <= keep * 2 + 2 ? hex : `${hex.slice(0, keep + 2)}…${hex.slice(-keep)}`;
}
