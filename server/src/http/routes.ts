import { isHex } from "viem";
import type { HostDesk } from "../host/desk";
import type { Store } from "../indexer/store";
import type { MerchantApi } from "../merchant/book";
import type { Relayer } from "../relayer/relayer";

/**
 * The HTTP API with no framework in it: each route takes a standard Request and returns a Response. The Next routes
 * in web/src/app/api/ call these, and so does the in-process server the API cycle uses (http/serve.ts), so both run
 * the same code. A getter that throws = the part is not configured → 503.
 */
const MAX_BODY_BYTES = 16_384;
const noStore = { "cache-control": "no-store" };

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore });
export const unavailable = (what: string) => json({ ok: false, error: "unavailable", message: `${what} is not available right now.` }, 503);

export function built<T>(get: () => T, label: string): T | undefined {
  try {
    return get();
  } catch (e) {
    console.error(`[${label}] not configured:`, e instanceof Error ? e.message : e);
    return undefined;
  }
}

/** Parse a small JSON body; a Response = refuse with it. */
export async function jsonBody(req: Request): Promise<unknown | Response> {
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return json({ ok: false, error: "bad_request", message: "Request body is too large." }, 413);
  if (text.trim() === "") return {};
  try {
    return JSON.parse(text);
  } catch {
    return json({ ok: false, error: "bad_request", message: "Invalid JSON." }, 400);
  }
}

/** POST /api/relay/<action> (ADR 0008). */
export async function relayPost(req: Request, action: string, getRelayer: () => Relayer, socketPeer?: string): Promise<Response> {
  const r = built(getRelayer, "relay");
  if (!r) return unavailable("Gasless mode");
  const body = await jsonBody(req);
  if (body instanceof Response) return body;
  const res = await r.handle(action, body, { headers: req.headers, socketPeer });
  return json(res.body, res.status);
}

/** GET /api/relay/status: is gasless mode on, today's use, and whether the demo guest can cover one more hold. */
export async function relayStatus(getRelayer: () => Relayer): Promise<Response> {
  const r = built(getRelayer, "relay");
  return json(r ? await r.status() : { enabled: false });
}

/** POST /api/merchants/<id>/book: the x402-style hold handshake (ADR 0010). */
export async function bookPost(req: Request, merchantId: string, getApi: () => MerchantApi, socketPeer?: string): Promise<Response> {
  const api = built(getApi, "merchant");
  if (!api) return unavailable("Booking");
  const body = await jsonBody(req);
  if (body instanceof Response) return body;
  const res = await api.book(merchantId, { headers: req.headers, socketPeer });
  return json(res.body, res.status);
}

/** GET /api/host/<merchantId>/holds: the merchant's open holds from the indexer (ADR 0013). */
export function hostHolds(merchantId: string, getDesk: () => HostDesk): Response {
  const desk = built(getDesk, "host");
  if (!desk) return unavailable("The host board");
  const res = desk.holds(merchantId);
  return json(res.body, res.status);
}

/** POST /api/host/<merchantId>/<capture|release> with the merchant's capture key (ADR 0013). */
export async function hostPost(req: Request, merchantId: string, action: string, getDesk: () => HostDesk, socketPeer?: string): Promise<Response> {
  const desk = built(getDesk, "host");
  if (!desk) return unavailable("The host board");
  const body = await jsonBody(req);
  if (body instanceof Response) return body;
  const res = await desk.act(merchantId, action, body, { headers: req.headers, socketPeer });
  return json(res.body, res.status);
}

/** GET /api/activity: live counts and the newest indexed events (ADR 0009). Reads SQLite only. */
export function activityGet(getActivity: () => { counts: unknown; events: unknown }): Response {
  const a = built(getActivity, "activity");
  return a ? json(a) : unavailable("Activity");
}

/** GET /api/holds/<holdId>: every indexed event of one hold, oldest first (the receipt page). */
export function holdGet(holdId: string, getStore: () => Store): Response {
  if (!isHex(holdId) || holdId.length !== 66) return json({ ok: false, error: "bad_request", message: "Hold id must be 32 bytes of hex." }, 400);
  const store = built(getStore, "activity");
  if (!store) return unavailable("Hold history");
  const events = store.holdEvents(holdId.toLowerCase() as `0x${string}`);
  return events.length === 0 ? json({ ok: false, error: "not_found", message: "No indexed hold with this id." }, 404) : json({ holdId, events });
}

/** GET /api/status: is the RPC answering and is the indexer keeping up (the banner on every page, ADR 0011). */
export async function statusGet(getStatus: () => Promise<unknown>): Promise<Response> {
  try {
    return json(await getStatus());
  } catch (e) {
    console.error("[status] not configured:", e instanceof Error ? e.message : e);
    return unavailable("Status");
  }
}

/**
 * GET routes answered by the read-only chain view (ADR 0012): /api/merchants/<id>, /api/holds/<id>/state,
 * /api/tx/<hash>, /api/balance/<address>. An RPC failure answers 503, never a stack trace.
 */
export async function viewGet<V>(getView: () => V, read: (view: V) => Promise<{ status: number; body: unknown }>): Promise<Response> {
  const view = built(getView, "view");
  if (!view) return unavailable("Chain reads");
  try {
    const res = await read(view);
    return json(res.body, res.status);
  } catch (e) {
    console.error("[view] rpc:", e instanceof Error ? e.message.split("\n")[0] : e);
    return unavailable("The network");
  }
}
