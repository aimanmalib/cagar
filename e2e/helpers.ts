import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type APIRequestContext, type Page, type TestInfo } from "@playwright/test";

/**
 * Shared helpers of the browser suite (ADR 0014). The stack is started by scripts/e2e.sh, which passes:
 *   E2E_BASE_URL    the app (`next start` with the indexer and keeper on)
 *   E2E_RPC         the chain (a local anvil chain or a local fork of Aevum)
 *   E2E_DEPLOYMENT  the deployment file written by `make deploy-local` / `make deploy-fork`
 *   E2E_CONFIG      the config the app was started with (config/cagar.json unless the stack wrote a test copy)
 *   SHOTS_DIR       where screenshots go (state/shots unless set)
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));

function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`${name} is not set: run the suite through scripts/e2e.sh`);
  return v;
}

type Json = Record<string, any>;
const readJson = (path: string): Json => JSON.parse(readFileSync(path, "utf8")) as Json;

export const CONFIG = readJson(process.env.E2E_CONFIG?.trim() || resolve(ROOT, "config/cagar.json"));
export const RPC = env("E2E_RPC");
export const DEPLOYMENT = readJson(env("E2E_DEPLOYMENT"));
export const LISTING: string = CONFIG.web.judgeListing;
export const MERCHANT: Json = CONFIG.merchants.find((m: Json) => m.id === LISTING);
export const DECIMALS: number = CONFIG.token.decimals;
export const SYMBOL: string = CONFIG.token.symbol;
export const GUEST_AMOUNT: string = CONFIG.guestHold.amount;
export const EN = readJson(resolve(ROOT, "locales/en.json"));
export const MS = readJson(resolve(ROOT, "locales/ms.json"));
const SHOTS = process.env.SHOTS_DIR?.trim() || resolve(ROOT, "state/shots");

/** Decimal token amount ("0.15") to base units. */
export function units(amount: string): bigint {
  const [whole, frac = ""] = amount.split(".");
  return BigInt(whole) * 10n ** BigInt(DECIMALS) + BigInt((frac + "0".repeat(DECIMALS)).slice(0, DECIMALS) || "0");
}

/** Base units to the app's display form: at least two decimals, no trailing zeros past them ("0.65"). */
export function amount(baseUnits: bigint): string {
  const scale = 10n ** BigInt(DECIMALS);
  const frac = (baseUnits % scale).toString().padStart(DECIMALS, "0").replace(/0+$/, "").padEnd(2, "0");
  return `${baseUnits / scale}.${frac}`;
}

export function cast(...args: string[]): string {
  return execFileSync("cast", args, { encoding: "utf8" }).trim();
}

/** keccak256(abi.encode((string label, uint256 amount)[])), as packages/cagar-sdk itemsHash. */
function itemsHash(lines: [string, bigint][]): string {
  const tuples = lines.map(([label, a]) => `("${label}",${a})`).join(",");
  return cast("keccak", cast("abi-encode", "f((string,uint256)[])", `[${tuples}]`));
}

/** Capture from the merchant's local capture account (an unlocked anvil account), outside the app. */
export function captureOnChain(holdId: string, lines: [string, bigint][]): void {
  const total = lines.reduce((s, [, a]) => s + a, 0n);
  cast("send", "--rpc-url", RPC, "--unlocked", "--from", MERCHANT.local.captureSigner, DEPLOYMENT.holdVault,
    "capture(bytes32,uint128,bytes32)", holdId, total.toString(), itemsHash(lines));
}

/** (status, captured, released) of a hold read from HoldVault. */
export function holdState(holdId: string): [string, string, string, string] {
  const out = cast("call", "--rpc-url", RPC, DEPLOYMENT.holdVault,
    "holdOf(bytes32)((address,uint64,address,uint8,uint128,uint128,uint128,bytes32))", holdId);
  const fields = out.replace(/\s*\[[^\]]*\]/g, "").replace(/^\(|\)$/g, "").split(",").map((f) => f.trim());
  return [fields[3], fields[4], fields[5], fields[6]];
}

/** A demo-guest hold placed through the relayer, returned once the indexer lists it on the host board. */
export async function demoHold(request: APIRequestContext): Promise<string> {
  const res = await request.post("/api/relay/demo-authorize", { data: { merchantId: LISTING } });
  const body = (await res.json()) as Json;
  expect(res.status(), JSON.stringify(body)).toBe(200);
  const holdId: string = body.holdId;
  await expect
    .poll(async () => {
      const list = (await (await request.get(`/api/host/${LISTING}/holds`)).json()) as Json;
      return (list.holds ?? []).some((h: Json) => h.holdId === holdId);
    }, { timeout: 90_000, intervals: [2_000] })
    .toBe(true);
  return holdId;
}

/** Collect uncaught page errors; call the returned function at the end of the test to assert there were none. */
export function watchErrors(page: Page): () => void {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return () => expect(errors, "uncaught errors on the page").toEqual([]);
}

/** The page does not scroll sideways (the root's scrollWidth fits its clientWidth). */
export async function expectNoOverflow(page: Page, label: string): Promise<void> {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(sw, `${label}: scrollWidth ${sw} > clientWidth ${cw}`).toBeLessThanOrEqual(cw);
}

export async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: resolve(SHOTS, `w4-${info.project.name}-${name}.png`), fullPage: true });
}

export async function setLang(page: Page, lang: "en" | "ms", baseURL: string): Promise<void> {
  await page.context().addCookies([{ name: "cagar-lang", value: lang, url: baseURL }]);
}

function leaves(tree: Json, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) =>
    typeof v === "string" ? [[prefix + k, v] as [string, string]] : leaves(v as Json, `${prefix}${k}.`),
  );
}

/**
 * English UI text that must not show on a Malay page: every English string whose Malay text differs, cut at its
 * {placeholders}, keeping fragments of 16 characters or more (shorter ones, like "Open", collide with names and data).
 */
export const ENGLISH_ONLY: string[] = (() => {
  const ms = new Map(leaves(MS));
  return leaves(EN)
    .filter(([k, v]) => ms.get(k) !== v && k !== "meta.title" && k !== "meta.description")
    .flatMap(([, v]) => v.split(/\{[^}]+\}/))
    .map((s) => s.trim())
    .filter((s) => s.length >= 16);
})();
