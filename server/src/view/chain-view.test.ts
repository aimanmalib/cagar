import { describe, expect, it } from "vitest";
import { keccak256, type Address, type Hex } from "viem";
import { HoldStatus } from "@cagar/sdk";
import { fixtureConfig } from "../relayer/fixtures";
import { route } from "../http/serve";
import { createChainView, type ChainReader } from "./chain-view";

// Frozen listing: names and addresses are set here, not read from the owner's config.
const SHOP = "0x00000000000000000000000000000000000000a1" as Address;
const OTHER = "0x00000000000000000000000000000000000000b2" as Address;
const config = fixtureConfig();
config.merchants = [
  {
    id: "shop",
    displayName: "Test Shop",
    demo: true,
    inDemoMandate: true,
    env: "MERCHANT_1",
    aevum: { merchant: SHOP, payout: SHOP, captureSigner: SHOP, quoteSigner: SHOP },
    local: { merchant: SHOP, payout: SHOP, captureSigner: SHOP, quoteSigner: SHOP },
  },
];
const ZERO_ADDR = "0x0000000000000000000000000000000000000000" as Address;
const ZERO_ID = `0x${"0".repeat(64)}` as Hex;
const holdId = keccak256("0x01");
const txHash = keccak256("0x02");

function reader(over: Partial<ChainReader> = {}): ChainReader {
  return {
    merchantOf: async (m) => (m === SHOP ? { displayName: "Test Shop", payout: SHOP, active: true } : { displayName: "", payout: ZERO_ADDR, active: false }),
    holdOf: async (id) =>
      id === holdId
        ? { payer: OTHER, expiresAt: 1_700_000_600n, merchant: SHOP, status: HoldStatus.Open, authorized: 1_000_000n, captured: 350_000n, released: 0n, mandateId: ZERO_ID }
        : { payer: ZERO_ADDR, expiresAt: 0n, merchant: ZERO_ADDR, status: HoldStatus.None, authorized: 0n, captured: 0n, released: 0n, mandateId: ZERO_ID },
    receipt: async (h) => (h === txHash ? { status: "success", blockNumber: 42n } : null),
    balanceOf: async () => 0n,
    ...over,
  };
}

const view = (r = reader()) => createChainView({ config, addressSet: "local", reader: r });

describe("chain view", () => {
  it("verifies a registered, active merchant whose on-chain name matches the listing", async () => {
    const res = await view().merchant("shop");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: "shop", address: SHOP, registered: true, active: true, nameOnChain: "Test Shop", verified: true });
  });

  it("does not verify an inactive merchant, a renamed one or an unregistered address", async () => {
    const inactive = await view(reader({ merchantOf: async () => ({ displayName: "Test Shop", payout: SHOP, active: false }) })).merchant("shop");
    expect(inactive.body).toMatchObject({ registered: true, active: false, verified: false });
    const renamed = await view(reader({ merchantOf: async () => ({ displayName: "Someone Else", payout: SHOP, active: true }) })).merchant("shop");
    expect(renamed.body).toMatchObject({ nameOnChain: "Someone Else", verified: false });
    const missing = await view(reader({ merchantOf: async () => ({ displayName: "", payout: ZERO_ADDR, active: false }) })).merchant("shop");
    expect(missing.body).toMatchObject({ registered: false, active: false, nameOnChain: null, verified: false });
    expect((await view().merchant("nope")).status).toBe(404);
  });

  it("reads one hold with the remaining amount and the listing id", async () => {
    const res = await view().hold(holdId.toUpperCase().replace("0X", "0x"));
    expect(res.body).toMatchObject({
      holdId, status: "open", merchantId: "shop", authorized: "1000000", captured: "350000", remaining: "650000", expiresAt: 1_700_000_600, mandateId: null,
    });
    expect((await view().hold(keccak256("0x03"))).status).toBe(404);
    expect((await view().hold("0x12")).status).toBe(400);
  });

  it("reports a closed hold with nothing remaining", async () => {
    const closed = reader({
      holdOf: async () => ({ payer: OTHER, expiresAt: 1n, merchant: SHOP, status: HoldStatus.Closed, authorized: 1_000_000n, captured: 350_000n, released: 650_000n, mandateId: ZERO_ID }),
    });
    expect((await view(closed).hold(holdId)).body).toMatchObject({ status: "closed", remaining: "0" });
  });

  it("answers pending until a transaction is mined", async () => {
    expect((await view().tx(txHash)).body).toMatchObject({ status: "success", blockNumber: 42 });
    expect((await view().tx(keccak256("0x04"))).body).toMatchObject({ status: "pending", blockNumber: null });
    expect((await view().tx("nope")).status).toBe(400);
  });

  it("returns a balance in base units with the token decimals", async () => {
    const res = await view(reader({ balanceOf: async () => 2_500_000n })).balance(OTHER.toLowerCase());
    expect(res.body).toMatchObject({ balance: "2500000", decimals: config.token.decimals });
    expect((await view().balance("0x12")).status).toBe(400);
  });

  it("serves the views over HTTP, and answers 503 when the RPC fails or no view is configured", async () => {
    const parts = { relayer: () => { throw new Error("x"); }, merchantApi: () => { throw new Error("x"); }, store: () => { throw new Error("x"); }, activityLimit: 1 };
    const failing = view(reader({ merchantOf: async () => { throw new Error("rpc down"); } }));
    const get = (path: string, v = view()) => route(new Request(`http://app${path}`), { ...parts, chainView: () => v });
    expect((await (await get("/api/merchants/shop")).json()).verified).toBe(true);
    expect((await (await get(`/api/holds/${holdId}/state`)).json()).remaining).toBe("650000");
    expect((await (await get(`/api/tx/${txHash}`)).json()).status).toBe("success");
    expect((await get(`/api/balance/${OTHER}`)).status).toBe(200);
    expect((await get("/api/merchants/shop", failing)).status).toBe(503);
    expect((await route(new Request("http://app/api/merchants/shop"), parts)).status).toBe(503);
  });
});
