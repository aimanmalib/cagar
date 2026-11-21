import { describe, expect, it } from "vitest";
import { keccak256 } from "viem";
import { CagarApiError, createCagarClient } from "./client";

type Reply = { status: number; body: unknown };

/** A fetch that answers from a list and records what was asked. */
function fakeFetch(replies: Reply[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = replies.shift()!;
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
  return { f, calls };
}

const quoteJson = {
  merchant: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
  merchantRef: keccak256("0x01"),
  amount: "1000000",
  holdSeconds: "600",
  quoteDeadline: "2000000000",
};

describe("createCagarClient", () => {
  it("reads a 402 as an offer with the quote parsed", async () => {
    const { f, calls } = fakeFetch([{ status: 402, body: { ok: false, error: "hold_required", quote: quoteJson, quoteSig: "0x12", vault: "0x01", chainId: 31337 } }]);
    const offer = await createCagarClient({ baseUrl: "http://x/", fetch: f }).requestQuote("seri pantai");
    expect(calls[0]!.url).toBe("http://x/api/merchants/seri%20pantai/book");
    expect(offer.parsed.amount).toBe(1_000_000n);
  });

  it("sends the hold id in X-Cagar-Hold and returns the booking", async () => {
    const holdId = keccak256("0x03");
    const { f, calls } = fakeFetch([{ status: 200, body: { ok: true, booking: { holdId, merchantId: "m" } } }]);
    const booking = await createCagarClient({ baseUrl: "http://x", fetch: f }).book("m", holdId);
    expect(new Headers(calls[0]!.init!.headers).get("x-cagar-hold")).toBe(holdId);
    expect(booking.holdId).toBe(holdId);
  });

  it("throws the server's code, message and contract error on a refusal", async () => {
    const { f } = fakeFetch([
      { status: 422, body: { ok: false, error: "reverted", message: "The contract refused this request: HoldNotExpired.", revert: "HoldNotExpired" } },
      { status: 402, body: { ok: false, error: "hold_not_accepted", reason: "too_small", message: "small" } },
      { status: 200, body: { ok: true } },
    ]);
    const c = createCagarClient({ baseUrl: "http://x", fetch: f });
    const relayed = await c.releaseExpired(keccak256("0x04")).catch((e: unknown) => e);
    expect(relayed).toBeInstanceOf(CagarApiError);
    expect(relayed).toMatchObject({ status: 422, code: "reverted", revert: "HoldNotExpired" });
    await expect(c.book("m", keccak256("0x05"))).rejects.toMatchObject({ status: 402, code: "hold_not_accepted" });
    // A merchant that books without asking for a hold is not following the handshake.
    await expect(c.requestQuote("m")).rejects.toMatchObject({ status: 200 });
  });

  it("chooses permit-and-register when the body carries a permit", async () => {
    const { f, calls } = fakeFetch([{ status: 200, body: { ok: true, hash: "0x1" } }, { status: 200, body: { ok: true, hash: "0x2" } }]);
    const c = createCagarClient({ baseUrl: "http://x", fetch: f });
    const mandate = {} as never;
    await c.registerMandate({ mandate, ownerSig: "0x1" });
    await c.registerMandate({ mandate, ownerSig: "0x1", permit: { value: "1", deadline: "2", signature: "0x3" } });
    expect(calls.map((x) => x.url)).toEqual(["http://x/api/relay/register-mandate", "http://x/api/relay/permit-and-register"]);
  });
});
