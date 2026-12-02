import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The live deploy files (ADR 0024) must stay in step with the config and with the host's rules. No Docker and no
 * network: these checks read the committed files, so they also hold in a fresh clone.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const config = JSON.parse(read("config/cagar.json")) as {
  accounts: Record<string, { env: string }>;
  merchants: { env: string }[];
};
const compose = read("deploy/compose.yaml");
const route = read("deploy/traefik.yaml.tmpl");
const dockerfile = read("deploy/Dockerfile");

/** The key names the running app signs with: relayer, demo guest, demo owner, agent, each merchant's capture and quote key. */
function keysTheAppUses(): string[] {
  const accounts = ["relayer", "demoGuest", "demoOwner", "agent"].map((k) => config.accounts[k]!.env);
  const merchants = config.merchants.flatMap((m) => [`${m.env}_CAPTURE_PRIVATE_KEY`, `${m.env}_QUOTE_SIGNER_PRIVATE_KEY`]);
  return [...accounts, ...merchants, "HACKATHON_ANTHROPIC_KEY"].sort();
}

/** Key names passed into the container by the compose `environment:` block. */
function composeKeys(text: string): string[] {
  return [...text.matchAll(/^\s+([A-Z0-9_]+): \$\{\1:\?\}$/gm)].map((m) => m[1]!).sort();
}

describe("deploy/compose.yaml", () => {
  it("passes exactly the keys the app signs with", () => {
    expect(composeKeys(compose)).toEqual(keysTheAppUses());
  });

  it("never passes a merchant payout key or the whole .env", () => {
    for (const m of config.merchants) expect(compose).not.toMatch(new RegExp(`\\b${m.env}_PRIVATE_KEY\\b`));
    expect(compose).not.toMatch(/env_file/);
  });

  it("names its service and container with the project prefix (the proxy network is shared)", () => {
    expect(compose).toMatch(/^services:\n {2}cagar:\n/m);
    expect(compose).toMatch(/container_name: cagar\n/);
  });

  it("keeps the indexer and agent databases in the state volume the image points at", () => {
    expect(compose).toMatch(/- \.\.\/state\/live:\/app\/state/);
    for (const v of ["CAGAR_DB=/app/state/", "CAGAR_AGENT_DB=/app/state/", "CAGAR_ALERT_FILE=/app/state/"]) expect(dockerfile).toContain(v);
    expect(dockerfile).toContain("CAGAR_NETWORK=aevum");
    expect(dockerfile).toContain("CAGAR_WORKER=on");
  });
});

/** Seconds in a compose duration such as `2s`, `1m30s` or `500ms`. */
function seconds(v: string | undefined): number {
  let total = 0;
  for (const [, n, u] of (v ?? "").matchAll(/([\d.]+)(ms|h|m|s)/g)) total += Number(n) * { h: 3600, m: 60, s: 1, ms: 0.001 }[u!]!;
  return total;
}

/** The `healthcheck:` block of the cagar service: test line and timing keys. */
function healthcheck(text: string): { test: string; timing: Record<string, string> } {
  const block = text.split(/^ {4}healthcheck:\n/m)[1]!.split(/^ {4}\S/m)[0]!;
  const timing = Object.fromEntries([...block.matchAll(/^ {6}(\w+): (\S+)$/gm)].map((m) => [m[1]!, m[2]!]));
  return { test: /^ {6}test: (.+)$/m.exec(block)![1]!, timing };
}

describe("deploy/compose.yaml healthcheck (ADR 0041)", () => {
  const hc = healthcheck(compose);

  it("probes /api/status with http.get, not fetch", () => {
    expect(hc.test).toContain("require('http').get('http://127.0.0.1:3000/api/status'");
    expect(hc.test).not.toContain("fetch(");
  });

  it("checks every 120 s with at most 3 retries, and every few seconds while starting", () => {
    expect(seconds(hc.timing.interval)).toBe(120);
    const retries = Number(hc.timing.retries);
    expect(retries).toBeGreaterThanOrEqual(1);
    expect(retries).toBeLessThanOrEqual(3);
    expect(seconds(hc.timing.start_period)).toBeGreaterThanOrEqual(30);
    expect(seconds(hc.timing.start_interval)).toBeGreaterThan(0);
    expect(seconds(hc.timing.start_interval)).toBeLessThanOrEqual(3);
  });
});

describe("deploy/deploy.sh health wait and rollback (ADR 0041)", () => {
  const deploy = read("deploy/deploy.sh");

  it("waits for the healthcheck through wait-healthy.sh with HEALTH_WAIT_S, 60 s by default", () => {
    expect(deploy).toMatch(/^HEALTH_WAIT_S=\$\{HEALTH_WAIT_S:-60\}$/m);
    expect(deploy).toMatch(/\.\/wait-healthy\.sh cagar "\$HEALTH_WAIT_S"/);
  });

  it("rolls back on an unhealthy container before holding the previous image or checking the public site", () => {
    const unhealthy = deploy.indexOf('log_run - rollback');
    expect(unhealthy).toBeGreaterThan(-1);
    expect(unhealthy).toBeLessThan(deploy.indexOf("hold_previous \"$old_id\""));
    expect(unhealthy).toBeLessThan(deploy.indexOf("code=$(status_code)"));
  });

  it("rolls back with the compose file from the previous image's commit", () => {
    expect(deploy).toMatch(/git -C \.\. show "\$\{TAG%%-\*\}:deploy\/compose\.yaml"/);
    expect(deploy).toContain("--project-directory .");
  });

  it("never takes the stack down or touches volumes", () => {
    expect(deploy).not.toMatch(/compose[^\n#]* down\b|--remove-orphans|docker volume|prune/);
  });
});

describe("deploy/traefik.yaml.tmpl", () => {
  it("compresses, sends X-Robots-Tag on every router and no-transform on pages", () => {
    const routers = route.split("\n  middlewares:\n")[0]!;
    const https = [...routers.matchAll(/middlewares: \[([^\]]+)\]/g)].map((m) => m[1]!);
    expect(https.filter((m) => m.includes("cagar-compress"))).toHaveLength(2);
    expect(https.filter((m) => m.includes("cagar-headers"))).toHaveLength(2);
    expect(route).toMatch(/X-Robots-Tag: "@ROBOTS@"/);
    expect(route).toMatch(/Cache-Control: "no-store, no-transform"/);
  });

  it("uses only placeholders deploy.sh fills", () => {
    const filled = new Set([...read("deploy/deploy.sh").matchAll(/s\|@([A-Z_]+)@\|/g)].map((m) => m[1]));
    for (const [, name] of route.matchAll(/@([A-Z_]+)@/g)) expect(filled).toContain(name);
  });
});
