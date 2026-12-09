import { describe, expect, it } from "vitest";
import { HoldStatus } from "@cagar/sdk";
import { signDemoAuthorize } from "./demo";
import { DEPLOYMENT, FIXTURE_RELAYER, fakeChain, fixtureConfig, guestAccount, revert } from "./fixtures";
import { createRelayer } from "./relayer";
import type { OpenHold } from "../indexer/store";

const NOW = Date.UTC(2026, 10, 21, 12);
const CF = "173.245.48.10";

function setup(opts: { demo?: boolean; openHolds?: () => OpenHold[] } = {}) {
  const config = fixtureConfig();
  const fake = fakeChain();
  let t = NOW;
  const logs: string[] = [];
  const relayer = createRelayer({
    config,
    addressSet: "local",
    deployment: DEPLOYMENT,
    chain: fake.chain,
    demoGuest: opts.demo === false ? undefined : guestAccount(),
    openHolds: opts.openHolds,
    now: () => t,
    sleep: async () => {},
    log: (l) => logs.push(l),
  });
  const merchant = config.merchants[0]!;
  const viaCloudflare = (visitor: string) => ({ headers: new Headers({ "x-forwarded-for": CF, "cf-connecting-ip": visitor }) });
  const direct = (peer: string, spoofed?: string) => ({
    headers: new Headers({ "x-forwarded-for": peer, ...(spoofed ? { "cf-connecting-ip": spoofed } : {}) }),
  });
  const signedBody = async (ref?: `0x${string}`) =>
    (await signDemoAuthorize(guestAccount(), {
      chainId: DEPLOYMENT.chainId,
      token: DEPLOYMENT.tusd8,
      holdVault: DEPLOYMENT.holdVault,
      merchant: merchant.local.merchant,
      amount: 1_000_000n,
      holdSeconds: 600,
      signatureSeconds: 600,
      now: Math.floor(t / 1000),
    }, ref)).body;
  return { relayer, fake, config, merchant, viaCloudflare, direct, signedBody, logs, advance: (ms: number) => (t += ms) };
}

describe("relayer", () => {
  it("submits a signed guest hold as a legacy-tx call to authorizeWithReceive only", async () => {
    const s = setup();
    const res = await s.relayer.handle("authorize", await s.signedBody(), s.viaCloudflare("198.51.100.1"));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, action: "authorize" });
    expect(s.fake.sent).toHaveLength(1);
    expect(s.fake.sent[0]!.call).toMatchObject({ address: DEPLOYMENT.holdVault, functionName: "authorizeWithReceive" });
    expect(s.fake.sent[0]!.nonce).toBe(0);
  });

  it("is idempotent by holdId: a repeated request replays the first hash and sends nothing", async () => {
    const s = setup();
    const body = await s.signedBody();
    const first = await s.relayer.handle("authorize", body, s.viaCloudflare("198.51.100.1"));
    const again = await s.relayer.handle("authorize", body, s.viaCloudflare("198.51.100.2"));
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ replayed: true, hash: first.body.hash });
    expect(s.fake.sent).toHaveLength(1);
  });

  it("refuses a concurrent duplicate while the first is in flight", async () => {
    const s = setup();
    const body = await s.signedBody();
    const [a, b] = await Promise.all([
      s.relayer.handle("authorize", body, s.viaCloudflare("198.51.100.1")),
      s.relayer.handle("authorize", body, s.viaCloudflare("198.51.100.2")),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(s.fake.sent).toHaveLength(1);
  });

  it("refuses a hold that already exists on chain without simulating or sending", async () => {
    const s = setup();
    s.fake.state.holdStatus = HoldStatus.Open;
    const res = await s.relayer.handle("authorize", await s.signedBody(), s.viaCloudflare("198.51.100.1"));
    expect(res).toMatchObject({ status: 409, body: { error: "hold_exists", revert: "HoldExists" } });
    expect(s.fake.sent).toHaveLength(0);
  });

  it("rate-limits by the real peer when cf-connecting-ip is spoofed from outside Cloudflare", async () => {
    const s = setup();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      // A fresh fake visitor each time: only the peer address should count.
      const res = await s.relayer.handle("release-expired", { holdId: `0x${String(i).padStart(64, "0")}` }, s.direct("203.0.113.7", `198.51.100.${i}`));
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).not.toContain(429);
    expect(statuses[5]).toBe(429);
  });

  it("lets the keeper release past a used-up per-IP budget, with the same idempotency", async () => {
    const s = setup();
    const noIp = { headers: new Headers() };
    for (let i = 0; i < 5; i++) expect((await s.relayer.handle("release-expired", {}, noIp)).status).toBe(400);
    expect((await s.relayer.handle("release-expired", {}, noIp)).status).toBe(429);
    const holdId = `0x${"ab".repeat(32)}`;
    const first = await s.relayer.releaseExpired(holdId);
    expect(first).toMatchObject({ status: 200, body: { action: "release-expired", holdId } });
    const again = await s.relayer.releaseExpired(holdId);
    expect(again.body).toMatchObject({ replayed: true, hash: first.body.hash });
    expect(s.fake.sent).toHaveLength(1);
    expect((await s.relayer.releaseExpired("0x12")).status).toBe(400);
  });

  it("gives each visitor behind Cloudflare their own per-IP budget", async () => {
    const s = setup();
    for (let i = 0; i < 4; i++) {
      const res = await s.relayer.handle("release-expired", { holdId: `0x${String(i).padStart(64, "0")}` }, s.viaCloudflare(`198.51.100.${i}`));
      expect(res.status).toBe(200);
    }
  });

  it("limits requests per payer per minute, then frees them", async () => {
    const s = setup();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await s.relayer.handle("authorize", await s.signedBody(), s.viaCloudflare(`198.51.100.${i}`));
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
    s.advance(61_000);
    expect((await s.relayer.handle("authorize", await s.signedBody(), s.viaCloudflare("198.51.100.9"))).status).toBe(200);
  });

  it("stops at the daily transaction cap", async () => {
    const s = setup();
    const codes: unknown[] = [];
    for (let i = 0; i < 5; i++) {
      const res = await s.relayer.handle("release-expired", { holdId: `0x${String(i).padStart(64, "0")}` }, s.viaCloudflare(`198.51.100.${i}`));
      codes.push(res.body.error ?? res.status);
    }
    expect(codes).toEqual([200, 200, 200, 200, "daily_limit"]);
  });

  it("returns the contract error name when simulation reverts, and frees the key", async () => {
    const s = setup();
    const holdId = `0x${"ab".repeat(32)}` as const;
    s.fake.state.simulateErrors.push(revert("HoldNotExpired", holdId));
    const res = await s.relayer.handle("release-expired", { holdId }, s.viaCloudflare("198.51.100.1"));
    expect(res).toMatchObject({ status: 422, body: { error: "reverted", revert: "HoldNotExpired" } });
    expect(s.fake.sent).toHaveLength(0);
    expect((await s.relayer.handle("release-expired", { holdId }, s.viaCloudflare("198.51.100.1"))).status).toBe(200);
  });

  it("retries a transient send failure and re-reads the nonce", async () => {
    const s = setup();
    s.fake.state.sendErrors.push(new Error("HTTP request failed. status: 502"));
    const res = await s.relayer.handle("release-expired", { holdId: `0x${"cd".repeat(32)}` }, s.viaCloudflare("198.51.100.1"));
    expect(res.status).toBe(200);
    expect(s.fake.state.pendingReads).toBe(2);
  });

  it("reports an empty relayer wallet plainly", async () => {
    const s = setup();
    s.fake.state.sendErrors.push(new Error("insufficient funds for gas * price + value"));
    const res = await s.relayer.handle("release-expired", { holdId: `0x${"ef".repeat(32)}` }, s.viaCloudflare("198.51.100.1"));
    expect(res).toMatchObject({ status: 503, body: { error: "relayer_out_of_gas" } });
    expect(s.logs.some((l) => l.includes("out of gas"))).toBe(true);
  });

  it("signs demo guest holds for listed merchants with a daily per-IP limit", async () => {
    const s = setup();
    const ok = await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.1"));
    expect(ok.status).toBe(200);
    const args = s.fake.sent[0]!.call.args as [{ payer: string; amount: bigint; merchant: string }];
    expect(args[0]).toMatchObject({ payer: guestAccount().address, amount: 1_000_000n, merchant: s.merchant.local.merchant });
    await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.1"));
    s.advance(61_000);
    const third = await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.1"));
    expect(third).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    const unknown = await s.relayer.handle("demo-authorize", { merchantId: "nope" }, s.viaCloudflare("198.51.100.2"));
    expect(unknown.status).toBe(400);
  });

  it("lets more visitors than the per-payer limit use the shared demo guest in the same minute (ADR 0058)", async () => {
    const s = setup();
    const ips = ["198.51.100.11", "198.51.100.12", "198.51.100.13", "198.51.100.14"];
    expect(ips.length).toBeGreaterThan(FIXTURE_RELAYER.perPayerPerMinute);
    const res = await Promise.all(ips.map((ip) => s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare(ip))));
    expect(res.map((r) => r.status)).toEqual([200, 200, 200, 200]);
  });

  it("names an empty demo guest wallet instead of passing the token's revert through, and keeps the visitor's demo holds", async () => {
    const s = setup();
    s.fake.state.tokenBalance = 999_999n; // one base unit under the 1.00 tUSD8 guest hold
    const low = await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.9"));
    expect(low).toMatchObject({ status: 503, body: { ok: false, error: "demo_guest_low" } });
    expect(low.body.revert).toBeUndefined();
    expect(s.fake.sent).toHaveLength(0);
    s.fake.state.tokenBalance = 1_000_000n;
    const ok = await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.9"));
    expect(ok.status).toBe(200);
  });

  it("says when the next demo hold is free, from the guest's open holds, and the status endpoint agrees", async () => {
    const at = Math.floor(NOW / 1000) + 300;
    const open: OpenHold = {
      holdId: `0x${"cd".repeat(32)}`, payer: guestAccount().address, merchant: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      amount: "1000000", captured: "0", expiresAt: at, mandateId: null,
    };
    const s = setup({ openHolds: () => [open] });
    s.fake.state.tokenBalance = 0n;
    const low = await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.9"));
    const retryAt = new Date((at + s.config.keeper.intervalSeconds) * 1000).toISOString();
    expect(low).toMatchObject({ status: 503, body: { error: "demo_guest_low", retryAt, retrySeconds: 300 + s.config.keeper.intervalSeconds } });
    expect(String(low.body.message)).not.toMatch(/hours/);
    expect((await s.relayer.status()).demo).toEqual({ ready: false, retryAt, retrySeconds: 300 + s.config.keeper.intervalSeconds });
    s.fake.state.tokenBalance = 1_000_000n;
    expect((await s.relayer.status()).demo).toEqual({ ready: true, retryAt: null, retrySeconds: null });
  });

  it("promises no time when no open guest hold refills the wallet, or the store cannot be read", async () => {
    const s = setup({ openHolds: () => { throw new Error("database is locked"); } });
    s.fake.state.tokenBalance = 0n;
    const low = await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.9"));
    expect(low.body).toMatchObject({ error: "demo_guest_low", retryAt: null, retrySeconds: null });
    expect(s.logs.some((l) => l.includes("database is locked"))).toBe(true);
  });

  it("refuses demo mode when no demo guest is configured", async () => {
    const s = setup({ demo: false });
    const res = await s.relayer.handle("demo-authorize", { merchantId: s.merchant.id }, s.viaCloudflare("198.51.100.1"));
    expect(res).toMatchObject({ status: 503, body: { error: "demo_off" } });
  });

  it("keys mandates by mandateId", async () => {
    const s = setup();
    const m = s.merchant.local.merchant;
    const body = {
      mandate: {
        owner: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
        agent: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
        maxPerHold: "1500000",
        maxOpenExposure: "3000000",
        maxHoldSeconds: "86400",
        validUntil: String(Math.floor(NOW / 1000) + 86400),
        merchants: [m],
        salt: `0x${"00".repeat(31)}01`,
      },
      ownerSig: `0x${"11".repeat(65)}`,
    };
    const res = await s.relayer.handle("register-mandate", body, s.viaCloudflare("198.51.100.1"));
    expect(res.body).toMatchObject({ ok: true, mandateId: `0x${"11".repeat(32)}` });
    expect(s.fake.sent[0]!.call).toMatchObject({ address: DEPLOYMENT.mandateBook, functionName: "registerMandate" });
  });
});
