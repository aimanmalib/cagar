import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compareRuntime, encodeAddresses, maskImmutables, verifyPlan } from "./verify-plan";

/** Explorer verification prepared without sending (ADR 0046). The bytecode match against Aevum runs in the gate's fork step. */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const json = (p: string) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;
const TOKEN = A(1);
const OWNER = A(2);
const REG = A(3);
const VAULT = A(4);
const BOOK = A(5);
const fixture = () => ({
  chain: 44005,
  transactions: [
    { transactionType: "CREATE", contractName: "MerchantRegistry", contractAddress: REG, arguments: [OWNER] },
    {
      transactionType: "CREATE",
      contractName: "HoldVault",
      contractAddress: VAULT,
      arguments: [TOKEN, REG],
      additionalContracts: [
        { transactionType: "CREATE", contractName: "MandateBook", address: BOOK, initCode: `0x6080${encodeAddresses([TOKEN, VAULT])}` },
      ],
    },
    { transactionType: "CALL", contractName: "MerchantRegistry", contractAddress: REG, arguments: [OWNER, "x"] },
  ],
});
const contracts = { chainId: 44005, merchantRegistry: REG, holdVault: VAULT, mandateBook: BOOK };

describe("verifyPlan", () => {
  it("names the three contracts with their constructor arguments", () => {
    const plan = verifyPlan(fixture(), contracts);
    expect(plan.map((p) => [p.name, p.address, p.target])).toEqual([
      ["MerchantRegistry", REG, "src/MerchantRegistry.sol:MerchantRegistry"],
      ["HoldVault", VAULT, "src/HoldVault.sol:HoldVault"],
      ["MandateBook", BOOK, "src/MandateBook.sol:MandateBook"],
    ]);
    expect(plan[0]!.constructorArgs).toBe(OWNER.slice(2).padStart(64, "0"));
    expect(plan[1]!.constructorArgs).toBe(encodeAddresses([TOKEN, REG]));
    expect(plan[2]!.constructorArgs).toBe(encodeAddresses([TOKEN, VAULT]));
  });

  it("refuses a broadcast that disagrees with the config", () => {
    expect(() => verifyPlan(fixture(), { ...contracts, holdVault: A(9) })).toThrow(/HoldVault: broadcast/);
    expect(() => verifyPlan(fixture(), { ...contracts, chainId: 1 })).toThrow(/chain 44005/);
  });

  it("refuses MandateBook init code that does not end with (token, vault)", () => {
    const b = fixture();
    b.transactions[1]!.additionalContracts![0]!.initCode = `0x6080${encodeAddresses([TOKEN, REG])}`;
    expect(() => verifyPlan(b, contracts)).toThrow(/MandateBook init code/);
  });

  it("refuses non-address constructor arguments", () => {
    expect(() => encodeAddresses(["Seri Pantai"])).toThrow(/not an address/);
  });

  it("agrees with the tracked Aevum broadcast and config/cagar.json", () => {
    const aevum = json("config/cagar.json").networks.aevum.contracts;
    const plan = verifyPlan(json("contracts/broadcast/Deploy.s.sol/44005/run-latest.json"), aevum);
    expect(plan.map((p) => p.address)).toEqual([aevum.merchantRegistry, aevum.holdVault, aevum.mandateBook]);
    for (const p of plan) expect(p.constructorArgs).toMatch(/^([0-9a-f]{64})+$/);
  });
});

describe("compareRuntime", () => {
  const refs = { "7": [{ start: 2, length: 2 }] };
  it("matches when only immutable slots differ", () => {
    expect(maskImmutables("0xaabbccdd", refs)).toBe("aabb0000");
    expect(compareRuntime("0xaabb0000", "0xAABB1234", refs)).toEqual({ match: true, bytes: 4, masked: 2 });
  });
  it("reports the first differing byte outside immutables", () => {
    expect(compareRuntime("0xaabb0000ee", "0xaacc1234ee", refs)).toMatchObject({ match: false, firstDiff: 1 });
    expect(compareRuntime("0xaabb0000", "0xaabb0000ff", {})).toMatchObject({ match: false });
  });
  it("never matches empty code (no contract at the address)", () => {
    expect(compareRuntime("0x", "0x", {}).match).toBe(false);
  });
});

describe("scripts/verify-explorer.sh", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cagar-verify-"));
    const exe = (name: string, body: string) => {
      const p = join(dir, "bin", name);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, `#!/bin/bash\n${body}\n`);
      chmodSync(p, 0o755);
    };
    // Fakes record every call; no network, no explorer.
    exe("forge", `echo "forge $*" >> "${dir}/calls"; echo '{"language":"Solidity"}'`);
    exe("cast", `echo "cast $*" >> "${dir}/calls"; echo 0x`);
    exe("curl", `echo "curl $*" >> "${dir}/calls"; echo "$FAKE_GITHUB"`);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (args: string[], github = '{"private":true}') => {
    const env: Record<string, string | undefined> = { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_GITHUB: github };
    for (const k of Object.keys(env)) if (k.startsWith("GIT_")) delete env[k];
    const r = spawnSync("bash", [join(ROOT, "scripts/verify-explorer.sh"), ...args], { env, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const calls = () => (existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").trim().split("\n") : []);

  it("writes three inputs and argument files and sends nothing by default", () => {
    const r = run(["--out", join(dir, "out")]);
    expect(r.code, r.out).toBe(0);
    expect(readdirSync(join(dir, "out")).sort()).toEqual(
      ["HoldVault", "MandateBook", "MerchantRegistry"].flatMap((n) => [`${n}.constructor-args.txt`, `${n}.standard-json-input.json`]),
    );
    expect(calls()).toHaveLength(3);
    for (const c of calls()) {
      expect(c).toMatch(/^forge verify-contract .* --show-standard-json-input$/);
      expect(c).toContain("--compiler-version 0.8.24 --evm-version shanghai --num-of-optimizations 200 --chain 44005");
    }
  });

  it("refuses --hantar while the repository is private and calls no verifier", () => {
    const r = run(["--hantar"]);
    expect(r.code).toBe(1);
    expect(r.out).toContain("is not public yet; nothing was sent");
    expect(calls().filter((c) => c.startsWith("forge"))).toEqual([]);
  });

  it("submits the three contracts with --hantar once the repository is public", () => {
    const r = run(["--hantar"], '{"private":false}');
    expect(r.code, r.out).toBe(0);
    const forge = calls().filter((c) => c.startsWith("forge"));
    expect(forge).toHaveLength(3);
    for (const c of forge) expect(c).toMatch(/--verifier blockscout --verifier-url https:\/\/\S+\/api\/ --watch$/);
  });
});
