import { keccak256, parseAbi, parseUnits, toHex, type Address, type Hex, type PublicClient } from "viem";
import { mandateToJson, permitTypes, signMandate, tusd8Domain, type Mandate, type RegisterMandateBody, type TypedDataSigner } from "@cagar/sdk";
import type { CagarConfig, Deployment } from "../../../scripts/lib/config";

/**
 * The demo mandate (PRD D8) and the owner's signatures that register it in one relayed transaction: an EIP-2612
 * permit of tUSD8 to the vault for the mandate's total limit, plus the mandate itself. The console's Create (E2)
 * and the agent smoke use this.
 */
export function demoMandate(c: CagarConfig, set: "aevum" | "local", owner: Address, agent: Address, nowSeconds: number, salt?: Hex): Mandate {
  const d = c.demoMandate;
  const units = (v: string) => parseUnits(v, c.token.decimals);
  return {
    owner,
    agent,
    maxPerHold: units(d.maxPerHold),
    maxOpenExposure: units(d.maxOpenExposure),
    maxHoldSeconds: BigInt(d.maxHoldSeconds),
    validUntil: BigInt(nowSeconds + d.validDays * 86_400),
    merchants: c.merchants.filter((m) => m.inDemoMandate).map((m) => m[set].merchant),
    salt: salt ?? keccak256(toHex(`cagar demo mandate ${owner} ${nowSeconds}`)),
  };
}

const noncesAbi = parseAbi(["function nonces(address owner) view returns (uint256)"]);

export async function signMandateWithPermit(
  owner: TypedDataSigner,
  m: Mandate,
  o: { chainId: number; deployment: Deployment; client: PublicClient; deadline: bigint },
): Promise<RegisterMandateBody> {
  const nonce = await o.client.readContract({ address: o.deployment.tusd8, abi: noncesAbi, functionName: "nonces", args: [owner.address] });
  const value = m.maxOpenExposure;
  const permit = await owner.signTypedData({
    domain: tusd8Domain(o.chainId, o.deployment.tusd8),
    types: permitTypes,
    primaryType: "Permit",
    message: { owner: owner.address, spender: o.deployment.holdVault, value, nonce, deadline: o.deadline },
  });
  const ownerSig = await signMandate(owner, o.chainId, o.deployment.mandateBook, m);
  return { mandate: mandateToJson(m), ownerSig, permit: { value: value.toString(), deadline: o.deadline.toString(), signature: permit } };
}
