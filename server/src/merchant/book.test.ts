import { describe, expect, it } from "vitest";
import { keccak256, type Address, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { HoldStatus, quoteFromJson, recoverQuoteSigner, type QuoteOffer } from "@cagar/sdk";
import { ANVIL_MNEMONIC } from "../../../scripts/lib/accounts";
import { DEPLOYMENT, fixtureConfig } from "../relayer/fixtures";
import { createMerchantApi, type HoldView } from "./book";

// Frozen values: the hold rules below are set here, not read from the owner's config.
const config = fixtureConfig();
config.guestHold.amount = "1.00";
config.guestHold.holdSeconds = 600;
config.merchantApi = { quoteSeconds: 300, minRemainingSeconds: 60, perIpPerMinute: 3 };
const [first, second] = config.merchants;
const signer = mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: 7 });
const NOW = 1_900_000_000;
const ctx = (hold?: string, ip = "198.51.100.1") =>
  ({ headers: new Headers({ "x-forwarded-for": ip, ...(hold === undefined ? {} : { "x-cagar-hold": hold }) }) });

function setup(hold: Partial<HoldView> = {}) {
  const view: HoldView = {
    payer: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    merchant: first!.local.merchant,
    status: HoldStatus.Open,
    authorized: 1_000_000n,
    expiresAt: BigInt(NOW + 600),
    ...hold,
  };
  const reads: Hex[] = [];
  const api = createMerchantApi({
    config,
    addressSet: "local",
    deployment: DEPLOYMENT,
    chainId: DEPLOYMENT.chainId,
    quoteSigners: new Map([[first!.id, signer]]),
    readHold: async (id) => (reads.push(id), view),
    now: () => NOW * 1000,
  });
  return { api, reads };
}

const holdId = keccak256("0x0a");

describe("merchant booking API (402 handshake)", () => {
  it("answers 402 with a quote signed by the merchant's quote signer", async () => {
    const res = await setup().api.book(first!.id, ctx());
    expect(res.status).toBe(402);
    const offer = res.body as unknown as QuoteOffer & { error: string };
    expect(offer.error).toBe("hold_required");
    expect(offer).toMatchObject({ vault: DEPLOYMENT.holdVault, chainId: DEPLOYMENT.chainId, merchantId: first!.id, displayName: first!.displayName });
    const quote = quoteFromJson(offer.quote);
    expect(quote).toMatchObject({ merchant: first!.local.merchant, amount: 1_000_000n, holdSeconds: 600n, quoteDeadline: BigInt(NOW + 300) });
    expect(await recoverQuoteSigner(DEPLOYMENT.chainId, DEPLOYMENT.holdVault, quote, offer.quoteSig)).toBe(signer.address);
  });

  it("gives every quote a fresh merchant reference", async () => {
    const { api } = setup();
    const a = (await api.book(first!.id, ctx())).body as unknown as QuoteOffer;
    const b = (await api.book(first!.id, ctx("", "198.51.100.2"))).body as unknown as QuoteOffer;
    expect(a.quote.merchantRef).not.toBe(b.quote.merchantRef);
  });

  it("books an open hold of this merchant that covers the quote", async () => {
    const { api, reads } = setup();
    const res = await api.book(first!.id, ctx(holdId.toUpperCase().replace("0X", "0x")));
    expect(res.status).toBe(200);
    expect(reads).toEqual([holdId]);
    expect(res.body.booking).toEqual({
      merchantId: first!.id, holdId, payer: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", authorized: "1000000", expiresAt: NOW + 600,
    });
  });

  const refusals: [string, Partial<HoldView>][] = [
    ["unknown_hold", { status: HoldStatus.None }],
    ["other_merchant", { merchant: second!.local.merchant as Address }],
    ["closed", { status: HoldStatus.Closed }],
    ["too_small", { authorized: 999_999n }],
    ["expiring", { expiresAt: BigInt(NOW + 59) }],
  ];
  for (const [reason, hold] of refusals) {
    it(`refuses a hold that is ${reason} with a fresh 402 quote`, async () => {
      const res = await setup(hold).api.book(first!.id, ctx(holdId));
      expect(res.status).toBe(402);
      expect(res.body).toMatchObject({ ok: false, error: "hold_not_accepted", reason });
      expect(res.body.quoteSig).toMatch(/^0x[0-9a-f]{130}$/);
    });
  }

  it("accepts a hold with exactly minRemainingSeconds left", async () => {
    expect((await setup({ expiresAt: BigInt(NOW + 60) }).api.book(first!.id, ctx(holdId))).status).toBe(200);
  });

  it("refuses unknown merchants, merchants without a quote key, malformed hold ids and floods", async () => {
    const { api, reads } = setup();
    expect((await api.book("nobody", ctx())).status).toBe(404);
    expect((await api.book(second!.id, ctx())).status).toBe(503);
    expect((await api.book(first!.id, ctx("0x1234"))).status).toBe(400);
    expect(reads).toEqual([]);
    const flood = setup().api;
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await flood.book(first!.id, ctx(undefined, "203.0.113.9"))).status);
    expect(statuses).toEqual([402, 402, 402, 429]);
  });
});
