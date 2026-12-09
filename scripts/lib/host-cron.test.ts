import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * deploy/monitor.sh and deploy/recycle-cron.sh (ADR 0044) run in a throwaway copy of the repo layout, with cron's
 * bare PATH and fakes for curl, node and tsx: no network, no chain, no key. The fakes record how they were called.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let dir: string;

function exe(path: string, body: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
}

function run(script: string, env: Record<string, string> = {}) {
  const r = spawnSync("bash", [join(dir, "deploy", script)], {
    env: { HOME: dir, PATH: `${join(dir, "bin")}:/usr/bin:/bin`, ...env },
    encoding: "utf8",
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

const notes = () => (existsSync(join(dir, "notes")) ? readFileSync(join(dir, "notes"), "utf8").trim().split("\n").filter(Boolean) : []);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cagar-cron-"));
  mkdirSync(join(dir, "deploy"));
  for (const f of ["monitor.sh", "recycle-cron.sh", "smoke-cron.sh"]) copyFileSync(join(ROOT, "deploy", f), join(dir, "deploy", f));
  writeFileSync(join(dir, "deploy/hos.env"), `CAGAR_DOMAIN=demo.invalid\nNOTIFY_CMD=${join(dir, "bin/notify")}\nNODE_DIR=${join(dir, "node22")}\n`);
  exe(join(dir, "bin/notify"), `printf '%s %s\\n' "$2" "$1" >> ${join(dir, "notes")}`);
  exe(join(dir, "bin/curl"), `printf '{"rpc":"up","indexer":"ok"}\\n200'`);
  exe(join(dir, "node22/node"), `echo "\${FAKE_NODE_MAJOR:-22}"`);
  // Fake tsx: balances.ts prints $dir/low; the cron scripts write their --out file and fail when $dir/fail-<script> exists.
  exe(
    join(dir, "scripts/node_modules/.bin/tsx"),
    [
      `echo "$*" >> ${join(dir, "tsx-calls")}`,
      `case "$*" in *balances.ts*) [ -e ${join(dir, "balances-broken")} ] && exit 1; cat ${join(dir, "low")} 2>/dev/null; exit 0 ;; esac`,
      `case "$*" in *judge-smoke.ts*) for a in "$@"; do [ "$prev" = --out ] && out=$a; prev=$a; done`,
      `  if [ -e ${join(dir, "fail-smoke")} ]; then echo '{"ok":false,"error":"receipt page /r/0x1 answered 502"}' > "$out"; exit 1; fi`,
      `  echo '{"ok":true}' > "$out"; echo "agent: guard off, MerchantNotAllowed from the contract"; exit 0 ;; esac`,
      `script=""; out=""; while [ $# -gt 0 ]; do case "$1" in *.ts) script=$1 ;; --out) out=$2; shift ;; esac; shift; done`,
      `[ -e ${join(dir, "fail-")}$script ] && exit 1`,
      `case "$script" in recycle.ts) echo '{"guestBefore":"1.15","guestAfter":"2.15","txs":[{}]}' > "$out" ;;`,
      `  topup-gas.ts) echo '{"relayerBefore":"0.9","relayerAfter":"0.88","txs":[{},{}]}' > "$out" ;; esac`,
    ].join("\n"),
  );
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deploy/monitor.sh balance watch", () => {
  const low = (lines: string[]) => writeFileSync(join(dir, "low"), lines.map((l) => `${l}\n`).join(""));

  it("warns once per low balance, stays quiet while it stays low, and notes the recovery", () => {
    low(["low\trelayer-gas\trelayer 0xR holds 0.1 tQDAY, below 0.2 tQDAY", "low\tguest-token\tdemo guest 0xG holds 0.5 tUSD8, below 1 tUSD8"]);
    run("monitor.sh");
    expect(notes()).toEqual([
      expect.stringMatching(/^warn Cagar demo balance low: relayer 0xR holds 0\.1 tQDAY/),
      expect.stringMatching(/^warn Cagar demo balance low: demo guest 0xG/),
    ]);
    run("monitor.sh");
    expect(notes()).toHaveLength(2);
    low(["low\tguest-token\tdemo guest 0xG holds 0.5 tUSD8, below 1 tUSD8", "low\towner-token\tdemo owner 0xO holds 1 tUSD8, below 1.5 tUSD8"]);
    run("monitor.sh");
    expect(notes().slice(2)).toEqual([expect.stringMatching(/^warn Cagar demo balance low: demo owner 0xO/)]);
    low([]);
    run("monitor.sh");
    expect(notes().slice(3)).toEqual(["info Cagar demo balances are all above their thresholds again."]);
    run("monitor.sh");
    expect(notes()).toHaveLength(4);
  });

  it("is silent when every balance is fine", () => {
    low([]);
    run("monitor.sh");
    expect(notes()).toEqual([]);
    expect(readFileSync(join(dir, "tsx-calls"), "utf8")).toContain("balances.ts --network aevum");
  });

  it("warns once when the balance check itself cannot run", () => {
    writeFileSync(join(dir, "balances-broken"), "");
    run("monitor.sh");
    run("monitor.sh");
    expect(notes()).toEqual([expect.stringMatching(/^warn Cagar demo balance low: the balance check could not read the chain/)]);
  });

  it("skips the balance check on a host without NODE_DIR", () => {
    writeFileSync(join(dir, "deploy/hos.env"), `CAGAR_DOMAIN=demo.invalid\nNOTIFY_CMD=${join(dir, "bin/notify")}\n`);
    low(["low\trelayer-gas\trelayer low"]);
    run("monitor.sh");
    expect(notes()).toEqual([]);
    expect(existsSync(join(dir, "tsx-calls"))).toBe(false);
  });
});

describe("deploy/recycle-cron.sh", () => {
  it("runs recycle then the gas top-up against Aevum with the repo .env, and logs one summary line", () => {
    const r = run("recycle-cron.sh");
    expect(r.code).toBe(0);
    const calls = readFileSync(join(dir, "tsx-calls"), "utf8").trim().split("\n");
    expect(calls).toEqual([
      "--env-file-if-exists=../.env recycle.ts --network aevum --out ../state/live/recycle-last.json",
      "--env-file-if-exists=../.env topup-gas.ts --network aevum --out ../state/live/topup-gas-last.json",
    ]);
    expect(r.out).toMatch(/guest 1\.15 -> 2\.15 tUSD8, 1 transfer\(s\); relayer 0\.9 -> 0\.88 tQDAY, 2 top-up\(s\)/);
    expect(notes()).toEqual([]);
  });

  it("refuses a node older than 22 (cron's /usr/bin/node)", () => {
    const r = run("recycle-cron.sh", { FAKE_NODE_MAJOR: "18" });
    expect(r.code).toBe(1);
    expect(r.out).toContain("Node 22 is needed");
    expect(existsSync(join(dir, "tsx-calls"))).toBe(false);
  });

  it("warns once while runs fail and notes the first run that succeeds", () => {
    writeFileSync(join(dir, "fail-recycle.ts"), "");
    expect(run("recycle-cron.sh").out).toContain("FAILED: recycling the demo guest's tUSD8 failed");
    run("recycle-cron.sh");
    expect(notes()).toEqual([expect.stringMatching(/^warn Cagar demo funding on demo\.invalid: recycling/)]);
    rmSync(join(dir, "fail-recycle.ts"));
    run("recycle-cron.sh");
    expect(notes().slice(1)).toEqual(["info Cagar demo funding runs normally again."]);
  });

  it("skips a run while another holds the lock", () => {
    mkdirSync(join(dir, "state/live"), { recursive: true });
    const lock = join(dir, "state/live/recycle.lock");
    const out = execFileSync("flock", [lock, "bash", join(dir, "deploy/recycle-cron.sh")], {
      env: { HOME: dir, PATH: `${join(dir, "bin")}:/usr/bin:/bin` },
      encoding: "utf8",
    });
    expect(out).toContain("skipped: another run holds the lock");
  });
});

describe("deploy/smoke-cron.sh (V3)", () => {
  const until = (iso: string) => {
    mkdirSync(join(dir, "config"), { recursive: true });
    writeFileSync(join(dir, "config/cagar.json"), JSON.stringify({ smoke: { until: iso, agentPreset: "outside" } }));
  };
  beforeEach(() => until("2999-12-15T23:59:00+08:00"));

  it("walks the judge path against the live site with the repo .env and stays quiet when it passes", () => {
    const r = run("smoke-cron.sh");
    expect(r.code).toBe(0);
    expect(readFileSync(join(dir, "tsx-calls"), "utf8").trim()).toBe(
      "--env-file-if-exists=../.env judge-smoke.ts --network aevum --app https://demo.invalid --out ../state/live/smoke-last.json",
    );
    expect(r.out).toMatch(/rc=0 agent: guard off, MerchantNotAllowed from the contract/);
    expect(notes()).toEqual([]);
  });

  it("warns with the failing step on every failed run and notes the first pass after", () => {
    writeFileSync(join(dir, "fail-smoke"), "");
    expect(run("smoke-cron.sh", { SMOKE_APP: "https://wrong.invalid" }).code).toBe(1);
    expect(notes()).toEqual([expect.stringMatching(/^warn Cagar judge-path smoke test on https:\/\/wrong\.invalid failed: receipt page \/r\/0x1 answered 502/)]);
    rmSync(join(dir, "fail-smoke"));
    run("smoke-cron.sh");
    expect(notes().slice(1)).toEqual(["info Cagar judge-path smoke test passes again on https://demo.invalid."]);
  });

  it("prefers CAGAR_NOTIFY_CMD over NOTIFY_CMD", () => {
    exe(join(dir, "bin/notify2"), `printf 'two %s\\n' "$2" >> ${join(dir, "notes")}`);
    writeFileSync(join(dir, "fail-smoke"), "");
    run("smoke-cron.sh", { CAGAR_NOTIFY_CMD: join(dir, "bin/notify2") });
    expect(notes()).toEqual(["two warn"]);
  });

  it("after smoke.until does nothing and exits 0, without starting node", () => {
    until("2000-01-01T00:00:00+08:00");
    const r = run("smoke-cron.sh", { FAKE_NODE_MAJOR: "18" });
    expect(r.code).toBe(0);
    expect(r.out).toContain("skipped: past smoke.until");
    expect(existsSync(join(dir, "tsx-calls"))).toBe(false);
  });
});
