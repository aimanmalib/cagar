/**
 * Gate step "secrets": gitleaks over the whole git history with its default rules, then fail on every finding except
 * checksummed public EVM addresses (ADR 0007). Secret values never reach the output.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, triage, type Finding } from "./lib/leaks";

const repo = process.argv[2] ?? ".";
const dir = mkdtempSync(join(tmpdir(), "cagar-leaks-"));
try {
  const report = join(dir, "report.json");
  const run = spawnSync(
    "gitleaks",
    ["git", "--no-banner", "--exit-code", "0", "--report-format", "json", "--report-path", report, repo],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  if (run.status !== 0) throw new Error(`gitleaks did not run (exit ${run.status ?? run.signal})`);
  const { leaks, addresses } = triage(JSON.parse(readFileSync(report, "utf8")) as Finding[]);
  for (const f of addresses) console.log(`public address, not a secret: ${describe(f)}`);
  for (const f of leaks) console.error(`LEAK: ${describe(f)}`);
  if (leaks.length > 0) {
    console.error(`secrets: ${leaks.length} finding(s)`);
    process.exitCode = 1;
  } else console.log(`secrets: no leaks (${addresses.length} public address finding(s) let through)`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
