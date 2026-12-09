/** Shapes of the JSON the pages read from the app's own API (ADR 0010–0012). Amounts are base-unit strings. */

export interface ApiFailure {
  ok: false;
  error: string;
  message?: string;
  /** Contract error name when the contract refused (relayer simulation). */
  revert?: string;
  /** `demo_guest_low`: when the demo guest can cover a hold again (ISO time; null = being refilled, ADR 0054). */
  retryAt?: string | null;
  retrySeconds?: number | null;
}

/** GET /api/relay/status, the part the checkout reads (ADR 0054). `demo` null = demo mode off or unreadable. */
export interface RelayStatus {
  enabled: boolean;
  demo?: { ready: boolean; retryAt: string | null; retrySeconds: number | null } | null;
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

/** GET /api/agent/mandate/<id> (ADR 0016): a mandate read from chain. Amounts are base-unit strings. */
export interface MandateView {
  ok: true;
  mandateId: `0x${string}`;
  owner: `0x${string}`;
  agent: `0x${string}`;
  demo: boolean;
  maxPerHold: string;
  maxOpenExposure: string;
  openExposure: string;
  maxHoldSeconds: number;
  validUntil: number;
  merchants: { address: `0x${string}`; merchantId: string | null }[];
  revoked: boolean;
}

/** One step of an agent run's transcript (server/src/agent/runner.ts). */
export type RunEntry =
  | { kind: "task"; text: string }
  | { kind: "text"; text: string }
  | { kind: "tool_call"; id: string; name: string; input: unknown }
  | {
      kind: "tool_result"; id: string; name: string; ok: boolean; result: Record<string, unknown>;
      block?: { by: "guard" | "contract" | "relayer"; name: string }; txHash?: `0x${string}`; holdId?: `0x${string}`;
    }
  | { kind: "stop"; reason: string }
  | { kind: "error"; message: string };

export type RunOutcome = "booked" | "held" | "blocked" | "no_hold" | "error" | "running";

export interface AgentRun {
  id: string;
  startedAt: string;
  model: string;
  task: string;
  compromised: boolean;
  mandateId: `0x${string}`;
  outcome: RunOutcome;
  transcript: RunEntry[];
  txHashes: `0x${string}`[];
  holdIds: `0x${string}`[];
}

/** POST /api/agent/run: a new run, or the last finished run of the same task replayed (a cap, a busy agent, no model key). */
export interface AgentRunAnswer {
  ok: true;
  replay: boolean;
  reason?: "daily_limit" | "ip_limit" | "no_model" | "busy";
  run: AgentRun;
}
