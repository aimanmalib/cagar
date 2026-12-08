import { ContractFunctionRevertedError, encodeErrorResult, type Hash, type Hex } from "viem";
import { mnemonicToAccount } from "viem/accounts";
import { loadConfig, type CagarConfig, type Deployment, type RelayerConfig } from "../../../scripts/lib/config";
import { ANVIL_MNEMONIC } from "../../../scripts/lib/accounts";
import { holdVaultAbi } from "@cagar/sdk";
import type { ContractCall, RelayChain } from "./chain";

/** Test-only values. Limits are frozen here so tests never depend on what the owner sets in the config. */
export const FIXTURE_RELAYER: RelayerConfig = {
  perIpPerMinute: 5,
  perPayerPerMinute: 3,
  demoGuestPerIpPerDay: 2,
  dailyTxLimit: 4,
  maxGuestHoldAmount: "5.00",
  maxSignatureSeconds: 3600,
  maxHoldSeconds: 259200,
  inFlightSeconds: 120,
  replaySeconds: 86400,
  retry: { attempts: 3, baseMs: 1, maxMs: 2 },
  trustedProxyHops: 1,
  cloudflareRanges: ["173.245.48.0/20"],
};

export function fixtureConfig(): CagarConfig {
  const c = structuredClone(loadConfig());
  c.relayer = structuredClone(FIXTURE_RELAYER);
  c.guestHold = { amount: "1.00", holdSeconds: 600, realWorldHoldSeconds: 259200, signatureSeconds: 600 };
  return c;
}

export const DEPLOYMENT: Deployment = {
  chainId: 31337,
  startBlock: 1,
  tusd8: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  merchantRegistry: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  holdVault: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
  mandateBook: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
};

export const guestAccount = () => mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: 1 });

export const revert = (errorName: "HoldExists" | "HoldNotExpired", holdId: Hex) =>
  new ContractFunctionRevertedError({
    abi: holdVaultAbi,
    functionName: "authorizeWithReceive",
    data: encodeErrorResult({ abi: holdVaultAbi, errorName, args: [holdId] }),
  });

/** In-memory chain: records sends, can be told to fail the next simulate/send calls. */
export function fakeChain() {
  const sent: { call: ContractCall; nonce: number }[] = [];
  const state = {
    simulateErrors: [] as unknown[],
    sendErrors: [] as unknown[],
    holdStatus: 0,
    /** tUSD8 balance every address reports, in base units. */
    tokenBalance: 1_000_000_000n,
    pendingReads: 0,
    nonce: 0,
  };
  const chain: RelayChain = {
    chainId: DEPLOYMENT.chainId,
    relayer: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    async simulate() {
      const e = state.simulateErrors.shift();
      if (e) throw e;
    },
    async send(call, nonce) {
      const e = state.sendErrors.shift();
      if (e) throw e;
      sent.push({ call, nonce });
      return `0x${(sent.length).toString(16).padStart(64, "0")}` as Hash;
    },
    async pendingNonce() {
      state.pendingReads++;
      return state.nonce + sent.length;
    },
    holdStatus: async () => state.holdStatus,
    mandateIdOf: async () => `0x${"11".repeat(32)}`,
    tokenBalance: async () => state.tokenBalance,
  };
  return { chain, sent, state };
}
