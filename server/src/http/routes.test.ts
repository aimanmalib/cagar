import { describe, expect, it, vi } from "vitest";
import { keccak256 } from "viem";
import type { Store } from "../indexer/store";
import type { MerchantApi } from "../merchant/book";
import type { Relayer } from "../relayer/relayer";
import { route, serveApi, type ApiParts } from "./serve";

const holdId = keccak256("0x01");
const broken = () => {
  throw new Error("CAGAR_NETWORK is not set");
};

function parts(): ApiParts & { handle: ReturnType<typeof vi.fn>; book: ReturnType<typeof vi.fn> } {
  const handle = vi.fn(async (action: string, body: unknown) => ({ status: 200, body: { ok: true, action, echo: body } }));
  const book = vi.fn(async (id: string, ctx: { headers: Headers }) => ({ status: 402, body: { id, hold: ctx.headers.get("x-cagar-hold") } }));
  const store = {
    counts: () => ({ holds: 1 }),
    recent: (n: number) => [{ n }],
    holdEvents: (id: string) => (id === holdId ? [{ kind: "HoldAuthorized" }] : []),
  } as unknown as Store;
  return {
    relayer: () => ({ handle, info: () => ({ enabled: true }), status: async () => ({ enabled: true }) }) as unknown as Relayer,
    merchantApi: () => ({ book }) as unknown as MerchantApi,
    store: () => store,
    activityLimit: 7,
    handle,
    book,
  };
}

const req = (path: string, init?: RequestInit) => new Request(`http://app${path}`, init);
const post = (path: string, body: string, headers: Record<string, string> = {}) => req(path, { method: "POST", body, headers });

describe("API routes", () => {
  it("routes relay, booking, activity and hold reads to their parts", async () => {
    const p = parts();
    const relayed = await route(post("/api/relay/authorize", '{"a":1}'), p);
    expect(await relayed.json()).toEqual({ ok: true, action: "authorize", echo: { a: 1 } });
    expect(relayed.headers.get("cache-control")).toBe("no-store");
    const booked = await route(post("/api/merchants/seri-pantai/book", "", { "x-cagar-hold": holdId }), p);
    expect(booked.status).toBe(402);
    expect(await booked.json()).toEqual({ id: "seri-pantai", hold: holdId });
    expect(await (await route(req("/api/activity"), p)).json()).toEqual({ counts: { holds: 1 }, events: [{ n: 7 }] });
    expect(await (await route(req(`/api/holds/${holdId}`), p)).json()).toEqual({ holdId, events: [{ kind: "HoldAuthorized" }] });
    expect(await (await route(req("/api/relay/status"), p)).json()).toEqual({ enabled: true });
  });

  it("refuses bad input before any part runs", async () => {
    const p = parts();
    expect((await route(post("/api/relay/authorize", "{"), p)).status).toBe(400);
    expect((await route(post("/api/relay/authorize", "x".repeat(16_385)), p)).status).toBe(413);
    expect((await route(req("/api/holds/0x12"), p)).status).toBe(400);
    expect((await route(req(`/api/holds/${keccak256("0x02")}`), p)).status).toBe(404);
    expect((await route(req("/api/relay/authorize"), p)).status).toBe(404);
    expect((await route(post("/api/merchants/a/b/book", ""), p)).status).toBe(404);
    expect(p.handle).not.toHaveBeenCalled();
    expect(p.book).not.toHaveBeenCalled();
  });

  it("answers 503 when a part is not configured", async () => {
    const p = { ...parts(), relayer: broken, merchantApi: broken, store: broken };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await route(post("/api/relay/authorize", "{}"), p)).status).toBe(503);
    expect((await route(post("/api/merchants/m/book", "{}"), p)).status).toBe(503);
    expect((await route(req("/api/activity"), p)).status).toBe(503);
    expect(await (await route(req("/api/relay/status"), p)).json()).toEqual({ enabled: false });
  });

  it("serves the same routes over node:http", async () => {
    const p = parts();
    const server = await serveApi(p);
    try {
      const res = await fetch(`${server.url}/api/merchants/m/book`, { method: "POST", headers: { "X-Cagar-Hold": holdId } });
      expect(res.status).toBe(402);
      expect(await res.json()).toEqual({ id: "m", hold: holdId });
    } finally {
      await server.close();
    }
  });
});
