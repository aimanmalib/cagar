import { describe, expect, it } from "vitest";
import { encodeAbiParameters, keccak256, recoverTypedDataAddress, toBytes, type Address, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import {
  authorizationNonce,
  holdIdOf,
  holdRequestTypes,
  holdVaultDomain,
  quoteFromJson,
  quoteHashOf,
  quoteToJson,
  receiveWithAuthorizationTypes,
  recoverQuoteSigner,
  signAgentHold,
  signGuestHold,
  signQuote,
  tusd8Domain,
  verifyReceipt,
  itemsHash,
  type HoldQuote,
} from "./index";

// Frozen test values: anvil's public test mnemonic and made-up contract addresses.
const MNEMONIC = "test test test test test test test test test test test junk";
const account = (i: number) => mnemonicToAccount(MNEMONIC, { addressIndex: i });
const VAULT: Address = "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0";
const TOKEN: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const CHAIN = 31337;
const quote: HoldQuote = {
  merchant: account(5).address,
  merchantRef: keccak256("0x01"),
  amount: 1_000_000n,
  holdSeconds: 600n,
  quoteDeadline: 2_000_000_000n,
};

describe("typed data", () => {
  it("quoteHashOf is the HoldQuote struct hash the contract computes", () => {
    const typeHash = keccak256(toBytes("HoldQuote(address merchant,bytes32 merchantRef,uint128 amount,uint64 holdSeconds,uint64 quoteDeadline)"));
    const expected = keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "address" }, { type: "bytes32" }, { type: "uint128" }, { type: "uint64" }, { type: "uint64" }],
        [typeHash, quote.merchant, quote.merchantRef, quote.amount, quote.holdSeconds, quote.quoteDeadline],
      ),
    );
    expect(quoteHashOf(quote)).toBe(expected);
  });

  it("a quote signature recovers to its signer and breaks when any term changes", async () => {
    const signer = account(8);
    const sig = await signQuote(signer, CHAIN, VAULT, quote);
    expect(await recoverQuoteSigner(CHAIN, VAULT, quote, sig)).toBe(signer.address);
    expect(await recoverQuoteSigner(CHAIN, VAULT, { ...quote, amount: quote.amount + 1n }, sig)).not.toBe(signer.address);
    expect(await recoverQuoteSigner(CHAIN + 1, VAULT, quote, sig)).not.toBe(signer.address);
  });

  it("a guest hold signs EIP-3009 to the vault with the nonce bound to the terms", async () => {
    const payer = account(1);
    const expiresAt = 1_900_000_600n;
    const { holdId, body } = await signGuestHold(payer, {
      chainId: CHAIN, token: TOKEN, holdVault: VAULT, merchant: quote.merchant, merchantRef: quote.merchantRef,
      amount: quote.amount, expiresAt, validBefore: 1_900_000_100n,
    });
    expect(holdId).toBe(holdIdOf(quote.merchant, quote.merchantRef));
    expect(body.terms).toEqual({ merchant: quote.merchant, merchantRef: quote.merchantRef, payer: payer.address, amount: "1000000", expiresAt: "1900000600" });
    const signer = await recoverTypedDataAddress({
      domain: tusd8Domain(CHAIN, TOKEN),
      types: receiveWithAuthorizationTypes,
      primaryType: "ReceiveWithAuthorization",
      message: { from: payer.address, to: VAULT, value: quote.amount, validAfter: 0n, validBefore: 1_900_000_100n, nonce: authorizationNonce(holdId, payer.address, quote.amount, expiresAt) },
      signature: body.signature,
    });
    expect(signer).toBe(payer.address);
  });

  it("an agent hold request names the quote hash and recovers to the agent", async () => {
    const agent = account(3);
    const mandateId = keccak256("0x02");
    const { holdId, body } = await signAgentHold(agent, { chainId: CHAIN, holdVault: VAULT, mandateId, quote, quoteSig: "0x12", requestDeadline: 5n });
    expect(holdId).toBe(holdIdOf(quote.merchant, quote.merchantRef));
    expect(body.quote).toEqual(quoteToJson(quote));
    const signer = await recoverTypedDataAddress({
      domain: holdVaultDomain(CHAIN, VAULT),
      types: holdRequestTypes,
      primaryType: "HoldRequest",
      message: { mandateId, quoteHash: quoteHashOf(quote), deadline: 5n },
      signature: body.agentSig,
    });
    expect(signer).toBe(agent.address);
  });
});

describe("wire forms", () => {
  it("round-trips a quote and refuses malformed fields", () => {
    expect(quoteFromJson(quoteToJson(quote))).toEqual(quote);
    expect(() => quoteFromJson({ ...quoteToJson(quote), amount: "1.5" })).toThrow(/quote.amount/);
    expect(() => quoteFromJson({ ...quoteToJson(quote), merchantRef: "0x01" as Hex })).toThrow(/merchantRef/);
    expect(() => quoteFromJson({ ...quoteToJson(quote), merchant: "nope" as Address })).toThrow(/merchant/);
  });
});

describe("receipts", () => {
  const items = [{ label: "Late check-out", amount: 150_000n }, { label: "Extra cleaning", amount: 200_000n }];
  const event = { itemsHash: itemsHash(items), amount: 350_000n };

  it("accepts the lines that were captured", () => {
    expect(verifyReceipt(items, event)).toEqual({ ok: true, total: 350_000n });
  });

  it("refuses a changed label, a changed amount or a total that differs from the event", () => {
    expect(verifyReceipt([{ ...items[0]!, label: "Late checkout" }, items[1]!], event)).toMatchObject({ ok: false, reason: "hash_mismatch" });
    expect(verifyReceipt([items[0]!, { ...items[1]!, amount: 200_001n }], event)).toMatchObject({ ok: false, reason: "hash_mismatch" });
    expect(verifyReceipt(items, { ...event, amount: 1n })).toMatchObject({ ok: false, reason: "amount_mismatch" });
  });
});
