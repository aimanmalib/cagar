import { recoverTypedDataAddress } from "viem";
import { describe, expect, it } from "vitest";
import { holdRequestTypes, holdVaultDomain, quoteFromJson, quoteHashOf } from "@cagar/sdk";
import { CHAIN_ID, MANDATE_ID, MERCHANT, VAULT, fakeDeps } from "./fixtures";
import { createMcpTools } from "./tools";

describe("place_hold", () => {
  it("signs the merchant's quote unchanged, relays it, waits for the receipt and books", async () => {
    const f = fakeDeps();
    const r = await createMcpTools(f.deps).placeHold({ merchantId: "seri-pantai" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result).toMatchObject({ merchantId: "seri-pantai", amount: "1 tUSD8", holdSeconds: 3600, booked: true, mandateId: MANDATE_ID });
    expect(f.sent).toHaveLength(1);
    const body = f.sent[0]!;
    expect(body.mandateId).toBe(MANDATE_ID);
    expect(BigInt(body.requestDeadline)).toBe(1_800_000_000n + 300n);
    // The agent signed a HoldRequest for this exact quote: the contract recovers the agent from it.
    const signer = await recoverTypedDataAddress({
      domain: holdVaultDomain(CHAIN_ID, VAULT), types: holdRequestTypes, primaryType: "HoldRequest",
      message: { mandateId: body.mandateId, quoteHash: quoteHashOf(quoteFromJson(body.quote)), deadline: BigInt(body.requestDeadline) },
      signature: body.agentSig,
    });
    expect(signer).toBe(f.agent.address);
    expect(f.booked).toEqual([r.result.holdId]);
    // Nothing secret or replayable goes back to the model: no key, no signature.
    expect(JSON.stringify(r)).not.toContain(f.agentKey.slice(2));
    expect(JSON.stringify(r)).not.toContain(body.agentSig.slice(2));
  });

  it("returns the contract's named error and books nothing when the relayer refuses", async () => {
    const f = fakeDeps({ revert: "MerchantNotAllowed" });
    const r = await createMcpTools(f.deps).placeHold({ merchantId: "outside" });
    expect(r).toMatchObject({ ok: false, error: "reverted", revert: "MerchantNotAllowed" });
    expect(f.booked).toEqual([]);
  });

  it("refuses a quote for another vault before signing anything", async () => {
    const f = fakeDeps({ quoteVault: MERCHANT });
    const r = await createMcpTools(f.deps).placeHold({ merchantId: "seri-pantai" });
    expect(r).toMatchObject({ ok: false, error: "wrong_vault" });
    expect(f.sent).toEqual([]);
  });

  it("reports a reverted transaction and an unknown merchant as refusals", async () => {
    expect(await createMcpTools(fakeDeps({ receipt: "reverted" }).deps).placeHold({ merchantId: "seri-pantai" })).toMatchObject({ ok: false, error: "reverted" });
    expect(await createMcpTools(fakeDeps().deps).placeHold({ merchantId: "nobody" })).toMatchObject({ ok: false, error: "unknown_merchant" });
  });

  it("keeps the hold id when the booking step fails after the hold is on chain", async () => {
    const r = await createMcpTools(fakeDeps({ bookFails: true }).deps).placeHold({ merchantId: "seri-pantai" });
    expect(r).toMatchObject({ ok: true, result: { booked: false, bookingError: "The hold does not match the quote." } });
  });

  it("needs a mandate: from the call or the server default", async () => {
    const f = fakeDeps();
    const tools = createMcpTools({ ...f.deps, defaultMandateId: undefined });
    expect(await tools.placeHold({ merchantId: "seri-pantai" })).toMatchObject({ ok: false, error: "no_mandate" });
    expect(await tools.placeHold({ merchantId: "seri-pantai", mandateId: "0x12" })).toMatchObject({ ok: false, error: "bad_input" });
    expect(await tools.placeHold({ merchantId: "seri-pantai", mandateId: MANDATE_ID })).toMatchObject({ ok: true });
  });
});

describe("hold_status and mandate_info", () => {
  it("reads a hold placed by place_hold, and refuses unknown or malformed ids", async () => {
    const tools = createMcpTools(fakeDeps().deps);
    const placed = await tools.placeHold({ merchantId: "seri-pantai" });
    if (!placed.ok) throw new Error(placed.message);
    const r = await tools.holdStatus({ holdId: placed.result.holdId as string });
    expect(r).toMatchObject({ ok: true, result: { status: "open", merchant: MERCHANT, held: "1 tUSD8", charged: "0 tUSD8", remaining: "1 tUSD8", mandateId: MANDATE_ID } });
    expect(await tools.holdStatus({ holdId: `0x${"1".repeat(64)}` })).toMatchObject({ ok: false, error: "unknown_hold" });
    expect(await tools.holdStatus({ holdId: "hold-1" })).toMatchObject({ ok: false, error: "bad_input" });
  });

  it("shows the mandate's caps and what is still free after a hold", async () => {
    const f = fakeDeps();
    const tools = createMcpTools(f.deps);
    expect(await tools.mandateInfo({})).toMatchObject({
      ok: true,
      result: { agentIsThisServer: true, maxPerHold: "1 tUSD8", maxOpenExposure: "3 tUSD8", openExposure: "0 tUSD8", canStillHold: "3 tUSD8", revoked: false, expired: false, merchants: [MERCHANT] },
    });
    await tools.placeHold({ merchantId: "seri-pantai" });
    expect(await tools.mandateInfo({ mandateId: MANDATE_ID })).toMatchObject({ ok: true, result: { openExposure: "1 tUSD8", canStillHold: "2 tUSD8" } });
    expect(await tools.mandateInfo({ mandateId: `0x${"2".repeat(64)}` })).toMatchObject({ ok: false, error: "unknown_mandate" });
  });
});
