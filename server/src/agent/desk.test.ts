import { describe, expect, it } from "vitest";
import {
  ContractFunctionRevertedError, encodeErrorResult, encodeFunctionData, recoverTypedDataAddress, toFunctionSelector, type Abi, type Address, type Hex,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { mandateBookAbi, mandateBookDomain, revokeTypes, signRevoke, type Mandate, type RegisterMandateBody } from "@cagar/sdk";
import { ANVIL_MNEMONIC } from "../../../scripts/lib/accounts";
import type { RelayResponse } from "../relayer/relayer";
import { DEPLOYMENT, fakeChain } from "../relayer/fixtures";
import { createRelayer } from "../relayer/relayer";
import { createMandateDesk } from "./desk";
import { agentAccount, agentConfig, fixtureMandate } from "./fixtures";

// Frozen test values: limits come from the fixture config, never from what the owner sets in config/cagar.json.
const NOW = 1_900_000_000_000;
const owner = mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: 2 });
const OWNER = owner.address;
const ID = `0x${"ab".repeat(32)}` as Hex;
const ctx = (ip = "198.51.100.7") => ({ headers: new Headers({ "x-forwarded-for": ip }) });
const zero: Mandate = { ...fixtureMandate(), owner: `0x${"00".repeat(20)}`, agent: `0x${"00".repeat(20)}`, merchants: [] };

function setup(o: { mandate?: Mandate; revoked?: boolean; relay?: RelayResponse } = {}) {
  const config = agentConfig();
  const fake = fakeChain();
  const relayer = createRelayer({ config, addressSet: "local", deployment: DEPLOYMENT, chain: fake.chain, now: () => NOW, sleep: async () => {}, log: () => {} });
  const signed: Mandate[] = [];
  const relayed: RegisterMandateBody[] = [];
  const desk = createMandateDesk({
    config, addressSet: "local", mandateBook: DEPLOYMENT.mandateBook, owner: OWNER, agent: agentAccount.address,
    async signRegister(m) {
      signed.push(m);
      return { mandate: {} as never, ownerSig: "0x01", permit: { value: "1", deadline: "1", signature: "0x02" } };
    },
    async relayRegister(body) {
      relayed.push(body);
      return o.relay ?? { status: 200, body: { ok: true, action: "permit-and-register", hash: `0x${"cd".repeat(32)}`, mandateId: ID } };
    },
    signRevoke: (mandateId, deadline) => signRevoke(owner, { chainId: DEPLOYMENT.chainId, mandateBook: DEPLOYMENT.mandateBook, mandateId, deadline }),
    relayRevoke: (body, c) => relayer.handle("revoke-with-sig", body, c),
    reads: {
      mandateOf: async (id) => (id === ID ? (o.mandate ?? fixtureMandate(config)) : zero),
      isRevoked: async () => o.revoked ?? false,
      openExposure: async () => 1_000_000n,
    },
    now: () => NOW, log: () => {}, newSalt: () => `0x${String(signed.length + 1).padStart(64, "0")}` as Hex,
  });
  return { desk, fake, signed, relayed, config };
}

describe("mandate desk", () => {
  it("creates the demo mandate for this server's agent with a fresh salt and relays it", async () => {
    const { desk, signed, relayed, config } = setup();
    const a = await desk.create(ctx());
    const b = await desk.create(ctx());
    expect(a).toMatchObject({ status: 200, body: { ok: true, mandateId: ID } });
    expect(b.status).toBe(200);
    expect(relayed).toHaveLength(2);
    expect(signed.map((m) => [m.owner, m.agent])).toEqual([[OWNER, agentAccount.address], [OWNER, agentAccount.address]]);
    expect(signed[0]!.salt).not.toBe(signed[1]!.salt);
    const allowed = config.merchants.filter((m) => m.inDemoMandate).map((m) => m.local.merchant);
    expect(signed[0]!.merchants).toEqual(allowed);
  });

  it("limits creates per visitor IP per day", async () => {
    const { desk, relayed, config } = setup();
    const n = config.agent.mandatesPerIpPerDay;
    for (let i = 0; i < n; i++) expect((await desk.create(ctx())).status).toBe(200);
    const over = await desk.create(ctx());
    expect(over).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect((await desk.create(ctx("203.0.113.5"))).status).toBe(200);
    expect(relayed).toHaveLength(n + 1);
  });

  it("passes a relayer refusal through unchanged", async () => {
    const refusal = { status: 422, body: { ok: false, error: "reverted", revert: "BadOwnerSig" } };
    const { desk } = setup({ relay: refusal });
    expect(await desk.create(ctx())).toEqual(refusal);
  });

  it("reads a mandate: terms, merchant ids, exposure, revoked, and whether it is the demo owner's", async () => {
    const { desk, config } = setup({ revoked: true });
    const res = await desk.view(ID.toUpperCase().replace("0X", "0x"));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      mandateId: ID, demo: true, maxPerHold: "1500000", maxOpenExposure: "3000000", openExposure: "1000000", maxHoldSeconds: 86_400, revoked: true,
    });
    expect((res.body.merchants as { merchantId: string }[]).map((m) => m.merchantId)).toEqual([config.merchants[0]!.id, config.merchants[1]!.id]);
  });

  it("answers 404 for an unknown mandate and 400 for a malformed id", async () => {
    const { desk } = setup();
    expect((await desk.view(`0x${"ef".repeat(32)}`)).status).toBe(404);
    expect((await desk.view("0x1234")).status).toBe(400);
    expect((await desk.revoke(`0x${"ef".repeat(32)}`, ctx())).status).toBe(404);
  });

  it("revokes by relaying the demo owner's signed revokeWithSig: the relayer pays, the owner sends nothing", async () => {
    const { desk, fake } = setup();
    const res = await desk.revoke(ID, ctx());
    expect(res).toMatchObject({ status: 200, body: { ok: true, action: "revoke", mandateId: ID } });
    expect(fake.sent.map((s) => [s.call.address, s.call.functionName])).toEqual([[DEPLOYMENT.mandateBook, "revokeWithSig"]]);
    const { abi, args } = fake.sent[0]!.call;
    // The call must encode with the ABI it carries (the fake chain does not encode; viem does on a real one).
    expect(encodeFunctionData({ abi: abi as Abi, functionName: "revokeWithSig", args }).slice(0, 10)).toBe(
      toFunctionSelector("revokeWithSig(bytes32,uint256,bytes)"),
    );
    const [mandateId, deadline, ownerSig] = args as [Hex, bigint, Hex];
    expect(mandateId).toBe(ID);
    expect(deadline).toBeGreaterThan(BigInt(NOW / 1000));
    const signer = await recoverTypedDataAddress({
      domain: mandateBookDomain(DEPLOYMENT.chainId, DEPLOYMENT.mandateBook), types: revokeTypes, primaryType: "Revoke",
      message: { mandateId, deadline }, signature: ownerSig,
    });
    expect(signer).toBe(OWNER);
  });

  it("refuses to revoke another owner's mandate, or one naming another agent", async () => {
    const other = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc" as Address;
    for (const mandate of [{ ...fixtureMandate(), owner: other }, { ...fixtureMandate(), agent: other }]) {
      const { desk, fake } = setup({ mandate });
      expect(await desk.revoke(ID, ctx())).toMatchObject({ status: 403, body: { error: "not_demo" } });
      expect(fake.sent).toHaveLength(0);
    }
  });

  it("names the contract error when the revoke would revert, and sends nothing", async () => {
    const { desk, fake } = setup();
    fake.state.simulateErrors.push(
      new ContractFunctionRevertedError({ abi: mandateBookAbi, functionName: "revokeWithSig", data: encodeErrorResult({ abi: mandateBookAbi, errorName: "MandateRevoked", args: [ID] }) }),
    );
    expect(await desk.revoke(ID, ctx())).toMatchObject({ status: 422, body: { error: "reverted", revert: "MandateRevoked" } });
    expect(fake.sent).toHaveLength(0);
  });

  it("says the relayer is out of gas, since the demo owner no longer pays for a revoke", async () => {
    const { desk, fake } = setup();
    fake.state.sendErrors.push(new Error("insufficient funds for gas * price + value"), new Error("insufficient funds"), new Error("insufficient funds"));
    expect(await desk.revoke(ID, ctx())).toMatchObject({ status: 503, body: { error: "relayer_out_of_gas" } });
  });

});
