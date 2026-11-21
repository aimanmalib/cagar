/** Shapes of the JSON the pages read from the app's own API (ADR 0010–0012). Amounts are base-unit strings. */

export interface ApiFailure {
  ok: false;
  error: string;
  message?: string;
  /** Contract error name when the contract refused (relayer simulation). */
  revert?: string;
}

export interface MerchantView {
  ok: true;
  id: string;
  displayName: string;
  demo: boolean;
  address: `0x${string}`;
  registered: boolean;
  active: boolean;
  nameOnChain: string | null;
  verified: boolean;
}

export interface HoldState {
  ok: true;
  holdId: `0x${string}`;
  status: "open" | "closed";
  payer: `0x${string}`;
  merchant: `0x${string}`;
  merchantId: string | null;
  authorized: string;
  captured: string;
  released: string;
  remaining: string;
  expiresAt: number;
  mandateId: `0x${string}` | null;
}

export interface TxState {
  ok: true;
  hash: `0x${string}`;
  status: "pending" | "success" | "reverted";
  blockNumber: number | null;
}

export interface HoldEvent {
  blockNumber: number;
  logIndex: number;
  blockTime: number;
  txHash: `0x${string}`;
  kind: "HoldAuthorized" | "Captured" | "Released";
  amount: string | null;
  expiresAt: number | null;
  data: { itemsHash?: `0x${string}`; totalCaptured?: string; expired?: boolean; merchantRef?: string };
}

export interface RelayOk {
  ok: true;
  hash: `0x${string}`;
  holdId: `0x${string}`;
  replayed?: boolean;
}

/** GET/POST JSON from the app's API. Never throws on an HTTP status; a network failure = `unavailable`. */
export async function callJson<T>(url: string, init?: RequestInit): Promise<{ status: number; body: T | ApiFailure }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init });
    const body = (await res.json().catch(() => ({ ok: false, error: "unavailable" }))) as T | ApiFailure;
    return { status: res.status, body };
  } catch {
    return { status: 0, body: { ok: false, error: "unavailable" } };
  }
}

export const postJson = <T>(url: string, body: unknown) =>
  callJson<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export function isFailure(b: unknown): b is ApiFailure {
  return typeof b === "object" && b !== null && (b as { ok?: unknown }).ok === false;
}

/** Explorer link for a transaction, or null on a local chain. */
export function txUrl(explorer: string | null | undefined, hash: string): string | null {
  return explorer ? `${explorer.replace(/\/+$/, "")}/tx/${hash}` : null;
}

/** One open hold on the host board (GET /api/host/<merchantId>/holds, ADR 0013). */
export interface HostHold {
  holdId: `0x${string}`;
  payer: `0x${string}`;
  amount: string;
  captured: string;
  remaining: string;
  expiresAt: number;
  expired: boolean;
  mandateId: `0x${string}` | null;
}

/** One row of GET /api/activity (newest first). merchantId is set when the event names a listed merchant. */
export interface ActivityEvent {
  blockNumber: number;
  logIndex: number;
  blockTime: number;
  txHash: `0x${string}`;
  kind: "HoldAuthorized" | "Captured" | "Released" | "MandateRegistered" | "MandateRevokedBy" | "ExposureChanged";
  holdId: `0x${string}` | null;
  mandateId: `0x${string}` | null;
  amount: string | null;
  merchantId: string | null;
  data: { expired?: boolean; openExposure?: string };
}
