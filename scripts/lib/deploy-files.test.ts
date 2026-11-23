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
