/**
 * Helper for scripts/verify-explorer.sh (ADR 0046). No network access and no keys.
 *
 *   tsx verify-explorer.ts plan --config <cagar.json> --broadcast <run-latest.json>
 *     prints one tab-separated line per contract: name, address, target, constructor args (hex, no 0x)
 *   tsx verify-explorer.ts compare --input <standard-json-input> --target <path:Name> --onchain <hex file> --solc <bin>
 *     compiles the input with solc and compares the runtime bytecode with the on-chain code (immutables masked)
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { compareRuntime, verifyPlan, type ImmutableReferences } from "./lib/verify-plan";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: "string" },
    broadcast: { type: "string" },
    input: { type: "string" },
    target: { type: "string" },
    onchain: { type: "string" },
    solc: { type: "string" },
  },
});

const need = (v: string | undefined, flag: string): string => {
  if (!v) throw new Error(`missing --${flag}`);
  return v;
};
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

function plan(): void {
  const config = readJson(need(values.config, "config"));
  const aevum = config.networks?.aevum?.contracts;
  if (!aevum) throw new Error("config has no networks.aevum.contracts");
  for (const p of verifyPlan(readJson(need(values.broadcast, "broadcast")), aevum)) {
    console.log([p.name, p.address, p.target, p.constructorArgs].join("\t"));
  }
}

function compare(): void {
  const target = need(values.target, "target");
  const [source, name] = target.split(":") as [string, string];
  const input = readJson(need(values.input, "input"));
  // Same sources and settings as the explorer gets; only the requested output differs.
  input.settings.outputSelection = {
    [source]: { [name]: ["evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] },
  };
  const run = spawnSync(need(values.solc, "solc"), ["--standard-json"], {
    input: JSON.stringify(input),
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(`solc exited ${run.status}: ${run.stderr.slice(0, 500)}`);
  const out = JSON.parse(run.stdout);
  const errors = (out.errors ?? []).filter((e: { severity: string }) => e.severity === "error");
  if (errors.length > 0) throw new Error(`solc: ${errors.map((e: { message: string }) => e.message).join("; ")}`);
  const evm = out.contracts?.[source]?.[name]?.evm?.deployedBytecode;
  if (!evm?.object) throw new Error(`solc produced no runtime bytecode for ${target}`);
  const refs: ImmutableReferences = evm.immutableReferences ?? {};
  const onChain = readFileSync(need(values.onchain, "onchain"), "utf8").trim();
  const r = compareRuntime(evm.object, onChain, refs);
  if (!r.match) {
    console.error(`${name}: MISMATCH (${r.bytes} bytes on chain, first difference at byte ${r.firstDiff})`);
    process.exit(1);
  }
  console.log(`${name}: runtime bytecode matches (${r.bytes} bytes, ${r.masked} immutable bytes masked)`);
}

const commands: Record<string, () => void> = { plan, compare };
const command = commands[positionals[0] ?? ""];
if (!command) {
  console.error("usage: verify-explorer.ts plan|compare …");
  process.exit(2);
}
command();
