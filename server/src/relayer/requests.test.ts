import { describe, expect, it } from "vitest";
import { RelayError } from "./errors";
import { DEPLOYMENT, fixtureConfig } from "./fixtures";
import { RELAYED_FUNCTIONS, parseSigned, type ParseContext } from "./requests";

const NOW = 1_800_000_000;
const MERCHANT = fixtureConfig().merchants[0]!.local.merchant;
const ctx: ParseContext = {
  now: NOW,
  limits: { maxGuestHold: 5_000_000n, maxSignatureSeconds: 3600, maxHoldSeconds: 259200 },
  contracts: { holdVault: DEPLOYMENT.holdVault, mandateBook: DEPLOYMENT.mandateBook },
  merchants: new Set([MERCHANT]),
};
const SIG = `0x${"11".repeat(64)}1b`;

function authorizeBody(over: Record<string, unknown> = {}, terms: Record<string, unknown> = {}) {
  return {
    terms: {
      merchant: MERCHANT,
      merchantRef: `0x${"22".repeat(32)}`,
      payer: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      amount: "1000000",
      expiresAt: String(NOW + 600),
      ...terms,
    },
    validAfter: "0",
    validBefore: String(NOW + 600),
    signature: SIG,
    ...over,
  };
}

function refusal(action: string, body: unknown): string {
  try {
    parseSigned(action, body, ctx);
  } catch (e) {
    expect(e).toBeInstanceOf(RelayError);
    return (e as RelayError).message;
  }
  throw new Error("expected a refusal");
}

describe("relayer allowlist", () => {
  it("relays exactly the five PRD D6 functions and revokeWithSig (ADR 0043)", () => {
    expect(Object.values(RELAYED_FUNCTIONS).sort()).toEqual(
      ["authorizeByAgent", "authorizeWithReceive", "permitAndRegister", "registerMandate", "releaseExpired", "revokeWithSig"],
    );
  });

  it("builds revokeWithSig from the owner's signature and refuses a passed or far deadline", () => {
    const mandateId = `0x${"ab".repeat(32)}`;
    const body = (deadline: number) => ({ mandateId, deadline: String(deadline), ownerSig: `0x${"11".repeat(65)}` });
    const call = parseSigned("revoke-with-sig", body(ctx.now + 60), ctx);
    expect([call.address, call.functionName, call.args[0], call.args[1]]).toEqual([ctx.contracts.mandateBook, "revokeWithSig", mandateId, BigInt(ctx.now + 60)]);
    expect(call.key).toEqual({ revoke: mandateId });
    expect(refusal("revoke-with-sig", body(ctx.now - 1))).toMatch(/already passed/);
    expect(refusal("revoke-with-sig", body(ctx.now + ctx.limits.maxSignatureSeconds + 1))).toMatch(/too far ahead/);
    expect(refusal("revoke-with-sig", { ...body(ctx.now + 60), ownerSig: "0x12" })).toMatch(/65-byte signature/);
  });

  it("refuses any other action", () => {
    expect(refusal("capture", {})).toMatch(/Unknown action/);
    expect(refusal("transfer", {})).toMatch(/Unknown action/);
  });

  it("builds authorizeWithReceive with v, r, s from a 65-byte signature", () => {
    const call = parseSigned("authorize", authorizeBody(), ctx);
    expect(call.functionName).toBe("authorizeWithReceive");
    expect(call.args[3]).toBe(27);
    expect(call.key).toHaveProperty("holdId");
  });

  it("refuses unknown merchants, zero or oversized amounts and bad windows", () => {
    expect(refusal("authorize", authorizeBody({}, { merchant: DEPLOYMENT.tusd8 }))).toMatch(/not a merchant/);
    expect(refusal("authorize", authorizeBody({}, { amount: "0" }))).toMatch(/above 0/);
    expect(refusal("authorize", authorizeBody({}, { amount: "5000001" }))).toMatch(/hold limit/);
    expect(refusal("authorize", authorizeBody({}, { amount: 1 }))).toMatch(/whole number/);
    expect(refusal("authorize", authorizeBody({}, { expiresAt: String(NOW + 259201) }))).toMatch(/too far/);
    expect(refusal("authorize", authorizeBody({ validBefore: String(NOW + 3601) }))).toMatch(/too far/);
    expect(refusal("authorize", authorizeBody({ validBefore: String(NOW) }))).toMatch(/already passed/);
    expect(refusal("authorize", authorizeBody({ signature: "0x1234" }))).toMatch(/65-byte/);
  });

  it("refuses mandates with no, too many or unlisted merchants", () => {
    const mandate = (merchants: unknown[]) => ({
      mandate: {
        owner: MERCHANT, agent: MERCHANT, maxPerHold: "1", maxOpenExposure: "1", maxHoldSeconds: "1",
        validUntil: String(NOW + 10), merchants, salt: `0x${"00".repeat(32)}`,
      },
      ownerSig: SIG,
    });
    expect(refusal("register-mandate", mandate([]))).toMatch(/1 to 8/);
    expect(refusal("register-mandate", mandate(Array(9).fill(MERCHANT)))).toMatch(/1 to 8/);
    expect(refusal("register-mandate", mandate([DEPLOYMENT.tusd8]))).toMatch(/not a merchant/);
    expect(parseSigned("register-mandate", mandate([MERCHANT]), ctx).functionName).toBe("registerMandate");
  });

  it("refuses agent holds longer than the relayer allows", () => {
    const body = {
      mandateId: `0x${"33".repeat(32)}`,
      quote: { merchant: MERCHANT, merchantRef: `0x${"44".repeat(32)}`, amount: "1", holdSeconds: "259201", quoteDeadline: String(NOW + 60) },
      quoteSig: SIG,
      requestDeadline: String(NOW + 60),
      agentSig: SIG,
    };
    expect(refusal("agent-hold", body)).toMatch(/holdSeconds/);
  });
});
