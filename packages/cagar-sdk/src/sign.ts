import { recoverTypedDataAddress, type Address, type Hex, type LocalAccount } from "viem";
import {
  authorizationNonce,
  holdIdOf,
  holdQuoteTypes,
  holdRequestTypes,
  holdVaultDomain,
  mandateBookDomain,
  mandateTypes,
  quoteHashOf,
  receiveWithAuthorizationTypes,
  revokeTypes,
  tusd8Domain,
  type HoldQuote,
  type Mandate,
} from "./typed-data";
import type { AgentHoldBody, AuthorizeBody, RevokeBody } from "./wire";
import { quoteToJson } from "./wire";

/** Anything that signs EIP-712 typed data: a viem LocalAccount, or a wallet client bound to an account. */
export type TypedDataSigner = Pick<LocalAccount, "address" | "signTypedData">;

export interface GuestHold {
  chainId: number;
  token: Address;
  holdVault: Address;
  merchant: Address;
  merchantRef: Hex;
  amount: bigint;
  /** Unix seconds; after this anyone may return the rest to the payer. */
  expiresAt: bigint;
  /** Unix seconds; the relayer must submit before this. */
  validBefore: bigint;
}

/**
 * The payer's one signature for a guest hold: an EIP-3009 ReceiveWithAuthorization to the vault whose nonce binds
 * the hold id, payer, amount and expiry, so the relayer cannot change the terms. Returns the relayer body.
 */
export async function signGuestHold(payer: TypedDataSigner, h: GuestHold): Promise<{ holdId: Hex; body: AuthorizeBody }> {
  const holdId = holdIdOf(h.merchant, h.merchantRef);
  const signature = await payer.signTypedData({
    domain: tusd8Domain(h.chainId, h.token),
    types: receiveWithAuthorizationTypes,
    primaryType: "ReceiveWithAuthorization",
    message: {
      from: payer.address,
      to: h.holdVault,
      value: h.amount,
      validAfter: 0n,
      validBefore: h.validBefore,
      nonce: authorizationNonce(holdId, payer.address, h.amount, h.expiresAt),
    },
  });
  return {
    holdId,
    body: {
      terms: { merchant: h.merchant, merchantRef: h.merchantRef, payer: payer.address, amount: h.amount.toString(), expiresAt: h.expiresAt.toString() },
      validAfter: "0",
      validBefore: h.validBefore.toString(),
      signature,
    },
  };
}

/** The merchant's quote signature (its registered `quoteSigner` signs). */
export function signQuote(quoteSigner: TypedDataSigner, chainId: number, holdVault: Address, quote: HoldQuote): Promise<Hex> {
  return quoteSigner.signTypedData({ domain: holdVaultDomain(chainId, holdVault), types: holdQuoteTypes, primaryType: "HoldQuote", message: quote });
}

/** Who signed a quote. Compare with the merchant's `quoteSigner` before trusting the quote. */
export function recoverQuoteSigner(chainId: number, holdVault: Address, quote: HoldQuote, quoteSig: Hex): Promise<Address> {
  return recoverTypedDataAddress({
    domain: holdVaultDomain(chainId, holdVault),
    types: holdQuoteTypes,
    primaryType: "HoldQuote",
    message: quote,
    signature: quoteSig,
  });
}

/** The agent's request to place the quoted hold under its mandate. Returns the relayer body for `agent-hold`. */
export async function signAgentHold(
  agent: TypedDataSigner,
  a: { chainId: number; holdVault: Address; mandateId: Hex; quote: HoldQuote; quoteSig: Hex; requestDeadline: bigint },
): Promise<{ holdId: Hex; body: AgentHoldBody }> {
  const agentSig = await agent.signTypedData({
    domain: holdVaultDomain(a.chainId, a.holdVault),
    types: holdRequestTypes,
    primaryType: "HoldRequest",
    message: { mandateId: a.mandateId, quoteHash: quoteHashOf(a.quote), deadline: a.requestDeadline },
  });
  return {
    holdId: holdIdOf(a.quote.merchant, a.quote.merchantRef),
    body: { mandateId: a.mandateId, quote: quoteToJson(a.quote), quoteSig: a.quoteSig, requestDeadline: a.requestDeadline.toString(), agentSig },
  };
}

/** The owner's signature over a mandate (MandateBook domain). */
export function signMandate(owner: TypedDataSigner, chainId: number, mandateBook: Address, mandate: Mandate): Promise<Hex> {
  return owner.signTypedData({
    domain: mandateBookDomain(chainId, mandateBook),
    types: mandateTypes,
    primaryType: "Mandate",
    message: { ...mandate, merchants: [...mandate.merchants] },
  });
}

/** The owner's signed revoke of a mandate. Returns the relayer body for `revoke-with-sig`; the owner pays no gas. */
export async function signRevoke(
  owner: TypedDataSigner,
  r: { chainId: number; mandateBook: Address; mandateId: Hex; deadline: bigint },
): Promise<RevokeBody> {
  const ownerSig = await owner.signTypedData({
    domain: mandateBookDomain(r.chainId, r.mandateBook),
    types: revokeTypes,
    primaryType: "Revoke",
    message: { mandateId: r.mandateId, deadline: r.deadline },
  });
  return { mandateId: r.mandateId, deadline: r.deadline.toString(), ownerSig };
}
