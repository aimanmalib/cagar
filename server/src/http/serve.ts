import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Store } from "../indexer/store";
import type { MerchantApi } from "../merchant/book";
import type { Relayer } from "../relayer/relayer";
import type { ChainView } from "../view/chain-view";
import type { HostDesk } from "../host/desk";
import { activityGet, bookPost, holdGet, hostHolds, hostPost, relayPost, relayStatus, viewGet } from "./routes";

/**
 * A plain node:http server for the same routes as the Next app (routes.ts), for scripts and smoke runs that need
 * the HTTP API without building the web app. Listens on 127.0.0.1 only.
 */
export interface ApiParts {
  relayer: () => Relayer;
  merchantApi: () => MerchantApi;
  store: () => Store;
  activityLimit: number;
  /** Read-only chain views (ADR 0012). Absent = those routes answer 503. */
  chainView?: () => ChainView;
  /** Host board (ADR 0013). Absent = those routes answer 503. */
  hostDesk?: () => HostDesk;
}

export async function route(req: Request, parts: ApiParts, socketPeer?: string): Promise<Response> {
  const path = new URL(req.url).pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const [api, first, second, third] = path;
  if (api === "api" && req.method === "POST" && first === "relay" && second && path.length === 3) {
    return relayPost(req, second, parts.relayer, socketPeer);
  }
  if (api === "api" && req.method === "GET" && first === "relay" && second === "status" && path.length === 3) return relayStatus(parts.relayer);
  if (api === "api" && req.method === "POST" && first === "merchants" && second && third === "book" && path.length === 4) {
    return bookPost(req, second, parts.merchantApi, socketPeer);
  }
  if (api === "api" && req.method === "GET" && first === "activity" && path.length === 2) {
    return activityGet(() => {
      const s = parts.store();
      return { counts: s.counts(), events: s.recent(parts.activityLimit) };
    });
  }
  if (api === "api" && req.method === "GET" && first === "holds" && second && path.length === 3) return holdGet(second, parts.store);
  if (api === "api" && first === "host" && second && third && path.length === 4) {
    const desk = parts.hostDesk ?? (() => { throw new Error("no host desk"); });
    if (req.method === "GET" && third === "holds") return hostHolds(second, desk);
    if (req.method === "POST") return hostPost(req, second, third, desk, socketPeer);
  }
  const view = parts.chainView ?? (() => { throw new Error("no chain view"); });
  if (api === "api" && req.method === "GET" && second && path.length === 3) {
    if (first === "merchants") return viewGet(view, (v) => v.merchant(second));
    if (first === "tx") return viewGet(view, (v) => v.tx(second));
    if (first === "balance") return viewGet(view, (v) => v.balance(second));
  }
  if (api === "api" && req.method === "GET" && first === "holds" && second && third === "state" && path.length === 4) {
    return viewGet(view, (v) => v.hold(second));
  }
  return Response.json({ ok: false, error: "not_found" }, { status: 404 });
}

async function toRequest(msg: IncomingMessage, origin: string): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const c of msg) chunks.push(c as Buffer);
  const headers = new Headers();
  for (const [k, v] of Object.entries(msg.headers)) if (typeof v === "string") headers.set(k, v);
  const hasBody = msg.method !== "GET" && msg.method !== "HEAD";
  return new Request(new URL(msg.url ?? "/", origin), { method: msg.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
}

async function send(res: ServerResponse, r: Response): Promise<void> {
  res.writeHead(r.status, Object.fromEntries(r.headers.entries()));
  res.end(Buffer.from(await r.arrayBuffer()));
}

export async function serveApi(parts: ApiParts, port = 0): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((msg, res) => {
    const origin = `http://${msg.headers.host ?? "127.0.0.1"}`;
    toRequest(msg, origin)
      .then((req) => route(req, parts, msg.socket.remoteAddress))
      .then((r) => send(res, r))
      .catch((e: unknown) => {
        console.error("[api] request failed:", e instanceof Error ? e.message : e);
        res.writeHead(500).end();
      });
  });
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  const { port: bound } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${bound}`,
    close: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}
