import { getAddress, keccak256, toHex, type Hash, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { CagarApiError, holdIdOf, quoteToJson, signQuote, type AgentHoldBody, type Mandate, type Offer } from "@cagar/sdk";
import type { HoldView, McpToolDeps } from "./tools";

/** Fakes for the tool tests: an in-memory chain and merchant/relayer API with real signatures. */
export const VAULT = getAddress("0x00000000000000000000000000000000000a0017");
export const CHAIN_ID = 31337;
export const MERCHANT = getAddress("0x00000000000000000000000000000000000beef1");
export const OUTSIDE = getAddress("0x00000000000000000000000000000000000beef2");
export const MANDATE_ID = keccak256(toHex("mandate")) as Hex;
const NOW = 1_800_000_000;

export function fakeDeps(o: { revert?: string; receipt?: "success" | "reverted"; bookFails?: boolean; quoteVault?: `0x${string}` } = {}) {
  const agentKey = generatePrivateKey();
  const agent = privateKeyToAccount(agentKey);
  const quoteSigner = privateKeyToAccount(generatePrivateKey());
  const mandate: Mandate = {
    owner: privateKeyToAccount(generatePrivateKey()).address, agent: agent.address, maxPerHold: 1_000_000n, maxOpenExposure: 3_000_000n,
    maxHoldSeconds: 86_400n, validUntil: BigInt(NOW + 3600), merchants: [MERCHANT], salt: keccak256(toHex("salt")),
  };
  const holds = new Map<Hex, HoldView>();
  const sent: AgentHoldBody[] = [];
  const booked: Hex[] = [];
  let open = 0n;
  let n = 0;

  const deps: McpToolDeps = {
    agent,
    defaultMandateId: MANDATE_ID,
    token: { symbol: "tUSD8", decimals: 6 },
    requestSeconds: 300,
    chain: {
      chainId: CHAIN_ID,
      holdVault: VAULT,
      mandateOf: async (id) => (id === MANDATE_ID ? mandate : { ...mandate, owner: getAddress("0x0000000000000000000000000000000000000000") }),
      isRevoked: async () => false,
      openExposure: async () => open,
      holdOf: async (id) =>
        holds.get(id) ?? { payer: mandate.owner, merchant: MERCHANT, status: 0, authorized: 0n, captured: 0n, released: 0n, expiresAt: 0n, mandateId: `0x${"0".repeat(64)}` },
      chainTime: async () => NOW,
      waitForReceipt: async () => o.receipt ?? "success",
    },
    api: {
      async requestQuote(merchantId): Promise<Offer> {
        if (merchantId === "nobody") throw new CagarApiError(404, "unknown_merchant", "No merchant with this id.");
        const quote = {
          merchant: merchantId === "outside" ? OUTSIDE : MERCHANT, merchantRef: keccak256(toHex(`ref${++n}`)), amount: 1_000_000n, holdSeconds: 3600n,
          quoteDeadline: BigInt(NOW + 600),
        };
        const quoteSig = await signQuote(quoteSigner, CHAIN_ID, VAULT, quote);
        return { quote: quoteToJson(quote), quoteSig, vault: o.quoteVault ?? VAULT, chainId: CHAIN_ID, merchantId, displayName: "Seri Pantai", parsed: quote };
      },
      async agentHold(body) {
        sent.push(body);
        if (o.revert) throw new CagarApiError(422, "reverted", `The contract refused: ${o.revert}`, o.revert);
        const holdId = holdIdOf(getAddress(body.quote.merchant), body.quote.merchantRef);
        const amount = BigInt(body.quote.amount);
        holds.set(holdId, { payer: mandate.owner, merchant: getAddress(body.quote.merchant), status: 1, authorized: amount, captured: 0n, released: 0n, expiresAt: BigInt(NOW + 3600), mandateId: body.mandateId });
        open += amount;
        return { ok: true, action: "agent-hold", hash: keccak256(toHex(`tx${sent.length}`)) as Hash, holdId };
      },
      async book(merchantId, holdId) {
        if (o.bookFails) throw new CagarApiError(409, "hold_mismatch", "The hold does not match the quote.");
        booked.push(holdId);
        return { merchantId, holdId, payer: mandate.owner, authorized: "1000000", expiresAt: NOW + 3600 };
      },
    },
  };
  return { deps, agent, agentKey, mandate, sent, booked, holds };
}
