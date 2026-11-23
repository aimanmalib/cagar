import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/**
 * The test gate retries the fork suite only when every failing test failed on an RPC transport error (ADR 0036).
 * The fixture lines follow the shape forge printed when the public RPC reset a connection mid-run.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT = join(ROOT, "scripts/fork-rpc-flake.sh");
const dir = mkdtempSync(join(tmpdir(), "fork-flake-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const reset =
  "[FAIL: EVM error; database error: failed to get storage for 0x4565 at 4: MPP HTTP request to https://rpc.example/ " +
  "failed: HTTP request failed: error sending request: client error (SendRequest): connection error: connection reset] " +
  "test_holdOnFork() (gas: 0)";
const timeout =
  "[FAIL: EVM error; database error: failed to get account for 0x4565: operation timed out] test_mandate() (gas: 0)";
const assertion = "[FAIL: HoldVault: amount above mandate cap] test_capOnFork() (gas: 81234)";

let n = 0;
function classify(lines: string[]): number | null {
  const log = join(dir, `run-${n++}.log`);
  writeFileSync(log, ["Ran 2 test suites in 1.2s", ...lines, ""].join("\n"));
  return spawnSync("bash", [SCRIPT, log]).status;
}

describe("fork-rpc-flake.sh", () => {
  it("accepts a run whose only failures are dropped RPC requests", () => {
    expect(classify(["Failing tests:", reset, timeout])).toBe(0);
  });

  it("rejects a run with one assertion failure among transport failures", () => {
    expect(classify([reset, assertion])).toBe(1);
  });

  it("rejects a run with no failing test listed", () => {
    expect(classify(["Ran 7 tests: 7 passed, 0 failed, 0 skipped"])).toBe(1);
  });
});
