/**
 * Source verification on the Aevum explorer, prepared without sending (ADR 0046). Pure helpers:
 *
 * - `verifyPlan` reads the Aevum deploy broadcast and config/cagar.json and returns, for each of the three Cagar
 *   contracts, its address, its source target and its ABI-encoded constructor arguments. The broadcast must agree
 *   with the config, so the files the explorer receives describe the contracts the app talks to.
 * - `compareRuntime` checks a recompiled runtime bytecode against `eth_getCode`, with immutable slots masked on
 *   both sides (their values are written by the constructor, so solc leaves zeros there).
 */

export type PlannedContract = {
  name: "MerchantRegistry" | "HoldVault" | "MandateBook";
  address: `0x${string}`;
  /** `path:Name` as forge and the explorer expect it, relative to contracts/. */
  target: string;
  /** ABI-encoded constructor arguments, hex without 0x. */
  constructorArgs: string;
};

type BroadcastTx = {
  transactionType: string;
  contractName?: string | null;
  contractAddress?: string | null;
  arguments?: string[] | null;
  additionalContracts?: { transactionType: string; contractName?: string; address: string; initCode: string }[];
};

type Broadcast = { chain?: number; transactions: BroadcastTx[] };

type AevumContracts = { chainId: number; merchantRegistry: string; holdVault: string; mandateBook: string };

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/** ABI encoding of a tuple of static addresses: one left-padded 32-byte word each. */
export function encodeAddresses(args: readonly string[]): string {
  return args
    .map((a) => {
      if (!ADDRESS.test(a)) throw new Error(`constructor argument ${a} is not an address`);
      return a.slice(2).toLowerCase().padStart(64, "0");
    })
    .join("");
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function created(broadcast: Broadcast, name: string): BroadcastTx {
  const found = broadcast.transactions.filter((t) => t.transactionType === "CREATE" && t.contractName === name);
  if (found.length !== 1) throw new Error(`broadcast has ${found.length} CREATE of ${name}, expected 1`);
  return found[0]!;
}

export function verifyPlan(broadcast: Broadcast, contracts: AevumContracts): PlannedContract[] {
  if (broadcast.chain !== undefined && broadcast.chain !== contracts.chainId) {
    throw new Error(`broadcast is for chain ${broadcast.chain}, config for ${contracts.chainId}`);
  }
  const registry = created(broadcast, "MerchantRegistry");
  const vault = created(broadcast, "HoldVault");
  const inner = (vault.additionalContracts ?? []).filter((c) => c.contractName === "MandateBook");
  if (inner.length !== 1) throw new Error(`HoldVault created ${inner.length} MandateBook, expected 1`);
  const book = inner[0]!;

  const plan: PlannedContract[] = [
    {
      name: "MerchantRegistry",
      address: registry.contractAddress as `0x${string}`,
      target: "src/MerchantRegistry.sol:MerchantRegistry",
      constructorArgs: encodeAddresses(registry.arguments ?? []),
    },
    {
      name: "HoldVault",
      address: vault.contractAddress as `0x${string}`,
      target: "src/HoldVault.sol:HoldVault",
      constructorArgs: encodeAddresses(vault.arguments ?? []),
    },
    {
      // Created inside the HoldVault constructor as MandateBook(token, vault): the broadcast has no argument list,
      // so the arguments are rebuilt and must be the tail of the recorded init code.
      name: "MandateBook",
      address: book.address as `0x${string}`,
      target: "src/MandateBook.sol:MandateBook",
      constructorArgs: encodeAddresses([(vault.arguments ?? [])[0] ?? "", vault.contractAddress ?? ""]),
    },
  ];
  if (!book.initCode.toLowerCase().endsWith(plan[2]!.constructorArgs)) {
    throw new Error("MandateBook init code does not end with (token, vault)");
  }
  const configured: Record<PlannedContract["name"], string> = {
    MerchantRegistry: contracts.merchantRegistry,
    HoldVault: contracts.holdVault,
    MandateBook: contracts.mandateBook,
  };
  for (const p of plan) {
    if (!ADDRESS.test(p.address)) throw new Error(`${p.name} has no address in the broadcast`);
    if (!same(p.address, configured[p.name])) {
      throw new Error(`${p.name}: broadcast ${p.address}, config ${configured[p.name]}`);
    }
    p.address = configured[p.name] as `0x${string}`;
  }
  return plan;
}

export type ImmutableReferences = Record<string, { start: number; length: number }[]>;

const strip = (hex: string) => hex.replace(/^0x/, "").toLowerCase();

/** Zero the byte ranges solc reserves for immutables (offsets in bytes). */
export function maskImmutables(hex: string, refs: ImmutableReferences): string {
  const chars = strip(hex).split("");
  for (const ranges of Object.values(refs)) {
    for (const { start, length } of ranges) chars.fill("0", start * 2, (start + length) * 2);
  }
  return chars.join("");
}

export type Comparison = { match: boolean; bytes: number; masked: number; firstDiff?: number };

export function compareRuntime(compiled: string, onChain: string, refs: ImmutableReferences): Comparison {
  const a = maskImmutables(compiled, refs);
  const b = maskImmutables(onChain, refs);
  const masked = Object.values(refs)
    .flat()
    .reduce((n, r) => n + r.length, 0);
  const bytes = b.length / 2;
  if (a.length === 0 || b.length === 0) return { match: false, bytes, masked, firstDiff: 0 };
  if (a === b) return { match: true, bytes, masked };
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return { match: false, bytes, masked, firstDiff: Math.floor(i / 2) };
}
