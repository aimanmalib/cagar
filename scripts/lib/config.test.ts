import { describe, expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { encodeAbiParameters, keccak256, parseUnits } from "viem";
import { signerFor } from "./accounts";
import { connectPolicyProblems, loadConfig, scriptPolicyProblems, securityHeaderProblems, validateConfig, type CagarConfig } from "./config";
import { authorizationNonce, holdIdOf, itemsHash } from "./holds";

// Checks the SHAPE of config/cagar.json and the rules scripts rely on, never the owner's values.
const config = loadConfig();
const clone = (): CagarConfig => structuredClone(config);

describe("config/cagar.json", () => {
  it("is valid", () => {
    expect(validateConfig(config)).toEqual([]);
  });

  it("rejects a recycle target below its threshold and a bad signature window", () => {
    const c = clone();
    c.recycle.guestBelow = "3.00";
    c.recycle.guestTarget = "2.00";
    c.recycle.signatureSeconds = 0;
    const problems = validateConfig(c).join("\n");
    expect(problems).toMatch(/recycle.guestTarget must not be below/);
    expect(problems).toMatch(/recycle.signatureSeconds/);
  });

  it("rejects a capture item without a Malay label", () => {
    const c = clone();
    c.captureItems[0]!.label.ms = "";
    expect(validateConfig(c).join()).toMatch(/en and an ms label/);
  });

  it("rejects a missing relayer block, bad limits and non-CIDR ranges", () => {
    const c = clone();
    c.relayer.perIpPerMinute = 0;
    c.relayer.trustedProxyHops = -1;
    c.relayer.retry.attempts = 1.5;
    c.relayer.cloudflareRanges = ["173.245.48.0"];
    c.relayer.maxHoldSeconds = c.guestHold.holdSeconds - 1;
    const problems = validateConfig(c).join("\n");
    for (const re of [/perIpPerMinute/, /trustedProxyHops/, /retry.attempts/, /not a CIDR/, /below guestHold/]) expect(problems).toMatch(re);
    const missing = clone() as Partial<CagarConfig>;
    delete missing.relayer;
    expect(validateConfig(missing as CagarConfig).join()).toMatch(/relayer block is missing/);
  });

  it("rejects a web block the app cannot use", () => {
    const c = clone();
    c.web.judgeListing = "no-such-stay";
    c.web.statusPollSeconds = 0;
    c.web.sdkUrl = "packages/cagar-sdk";
    c.web.deckUrl = "";
    const problems = validateConfig(c).join("\n");
    expect(problems).toMatch(/judgeListing must be a merchant id/);
    expect(problems).toMatch(/web.sdkUrl must be an https URL/);
    expect(problems).toMatch(/web.deckUrl must be an https URL$/m);
    expect(problems).toMatch(/web.statusPollSeconds/);
    expect(problems).not.toMatch(/videoUrl/);
    c.web.videoUrl = "http://example.com/demo.mp4";
    expect(validateConfig(c).join("\n")).toMatch(/web.videoUrl must be an https URL or empty/);
    c.web.videoUrl = "https://example.com/demo.mp4";
    expect(validateConfig(c).join("\n")).not.toMatch(/videoUrl/);
    expect(problems).not.toMatch(/videoPoster/);
    for (const bad of ["video-poster.webp", "https://example.com/p.webp", "/p.gif", "/../p.webp/x"]) {
      c.web.videoPoster = bad;
      expect(validateConfig(c).join("\n"), bad).toMatch(/web.videoPoster must be a site path to an image or empty/);
    }
    c.web.videoPoster = "";
    expect(validateConfig(c).join("\n")).not.toMatch(/videoPoster/);
    expect(problems).not.toMatch(/agentRefusal/);
    for (const [tx, network, error] of [["0x361b78", "aevum", "MerchantNotAllowed"], ["", "mainnet", "MerchantNotAllowed"], ["", "aevum", "not a revert"]] as const) {
      Object.assign(c.web, { agentRefusalTx: tx, agentRefusal: { network, error } });
      expect(validateConfig(c).join("\n"), `${tx} ${network} ${error}`).toMatch(/web.agentRefusalTx must be a transaction hash or empty/);
    }
    Object.assign(c.web, { agentRefusalTx: "", agentRefusal: { network: "aevum", error: "MerchantNotAllowed" } });
    expect(validateConfig(c).join("\n")).not.toMatch(/agentRefusal/);
    expect(validateConfig(c).join("\n")).not.toMatch(/previewBots/);
    for (const bad of [[], ["Whats App"], [7]]) {
      c.web.previewBots = bad as string[];
      expect(validateConfig(c).join("\n")).toMatch(/web.previewBots must be a list of crawler names/);
    }
    const missing = clone() as Partial<CagarConfig>;
    delete missing.web;
    expect(validateConfig(missing as CagarConfig).join()).toMatch(/web block is missing/);
  });

  it("requires security headers that keep other sites from framing the pages (ADR 0033)", () => {
    const c = clone();
    expect(securityHeaderProblems(c.web.securityHeaders)).toEqual([]);
    c.web.securityHeaders = { ...c.web.securityHeaders, "Content-Security-Policy": "object-src 'none'" };
    expect(validateConfig(c).join()).toMatch(/must set frame-ancestors/);
    expect(securityHeaderProblems({ "Bad Name": "x", "X-Ok": "a\r\nSet-Cookie: y" }).join("\n")).toMatch(/not a header name[\s\S]*one-line/);
    expect(securityHeaderProblems(["x"]).join()).toMatch(/must be an object/);
  });

  it("limits pages to their own server and the RPC origins (ADR 0035)", () => {
    const c = clone();
    expect(connectPolicyProblems(c.web.connectPolicy)).toEqual([]);
    c.web.connectPolicy = "connect-src 'self'";
    expect(validateConfig(c).join()).toMatch(/must contain 'self' and \{rpc\}/);
    for (const wide of ["*", "https:", "wss:"]) expect(connectPolicyProblems(`connect-src 'self' {rpc} ${wide}`).join()).toMatch(/any host/);
    expect(connectPolicyProblems("connect-src 'self' {rpc}; img-src *").join()).toMatch(/one connect-src/);
    expect(connectPolicyProblems(undefined).join()).toMatch(/one connect-src/);
  });

  it("requires a nonce script policy without inline or eval escape hatches (ADR 0034)", () => {
    const c = clone();
    expect(scriptPolicyProblems(c.web.scriptPolicy, c.web.scriptPolicyDevExtra)).toEqual([]);
    c.web.scriptPolicy = "script-src 'self'";
    expect(validateConfig(c).join()).toMatch(/must contain 'nonce-\{nonce\}'/);
    expect(scriptPolicyProblems("script-src 'nonce-{nonce}' 'unsafe-inline'", "x").join()).toMatch(/unsafe-inline/);
    expect(scriptPolicyProblems("default-src 'self'", "x").join()).toMatch(/one script-src directive/);
    expect(scriptPolicyProblems("script-src 'nonce-{nonce}'; img-src *", "a;b").join("\n")).toMatch(/one script-src[\s\S]*DevExtra/);
  });

  it("rejects indexer and keeper values the polling loop cannot use", () => {
    const c = clone();
    c.indexer.pollSeconds = 0;
    c.indexer.confirmations = -1;
    c.indexer.chunkBlocks = c.indexer.rescanBlocks;
    c.keeper.alertAfterFailures = 2.5;
    const problems = validateConfig(c).join("\n");
    for (const re of [/indexer.pollSeconds/, /indexer.confirmations/, /chunkBlocks must be larger/, /keeper.alertAfterFailures/]) {
      expect(problems).toMatch(re);
    }
    const missing = clone() as Partial<CagarConfig>;
    delete missing.keeper;
    expect(validateConfig(missing as CagarConfig).join()).toMatch(/indexer and keeper blocks are required/);
  });

  it("rejects merchant API values the booking handshake cannot use", () => {
    const c = clone();
    c.merchantApi.quoteSeconds = 0;
    c.merchantApi.perIpPerMinute = 1.5;
    c.merchantApi.minRemainingSeconds = c.guestHold.holdSeconds;
    const problems = validateConfig(c).join("\n");
    for (const re of [/merchantApi.quoteSeconds/, /merchantApi.perIpPerMinute/, /minRemainingSeconds must be below/]) expect(problems).toMatch(re);
    const missing = clone() as Partial<CagarConfig>;
    delete missing.merchantApi;
    expect(validateConfig(missing as CagarConfig).join()).toMatch(/merchantApi block is missing/);
  });

  it("rejects a cycle that captures an unknown item", () => {
    const c = clone();
    c.cycleA.captures = [["no-such-item"]];
    expect(validateConfig(c).join()).toMatch(/unknown item/);
  });

  it("rejects agent cycles that swap the merchant inside and outside the mandate", () => {
    const c = clone();
    [c.agentCycles.merchant, c.agentCycles.outsideMerchant] = [c.agentCycles.outsideMerchant, c.agentCycles.merchant];
    c.agentCycles.captures = ["no-such-item"];
    c.agentCycles.revertGas = 100.5;
    const problems = validateConfig(c).join();
    for (const re of [/agentCycles.merchant/, /agentCycles.outsideMerchant/, /agentCycles.captures/, /agentCycles.revertGas/]) expect(problems).toMatch(re);
  });

  it("rejects duplicate merchant ids and non-checksummed addresses", () => {
    const c = clone();
    c.merchants.push(structuredClone(c.merchants[0]!));
    c.merchants[1]!.aevum.payout = c.merchants[1]!.aevum.payout.toLowerCase() as `0x${string}`;
    const problems = validateConfig(c).join();
    expect(problems).toMatch(/used twice/);
    expect(problems).toMatch(/checksummed/);
  });

  it("rejects zero or malformed amounts", () => {
    const c = clone();
    c.guestHold.amount = "0";
    c.demoMandate.maxPerHold = "1,50";
    const problems = validateConfig(c).join();
    expect(problems).toMatch(/guestHold.amount must be above 0/);
    expect(problems).toMatch(/maxPerHold must be a decimal string/);
  });

  it("keeps the cycle within the guest hold", () => {
    const amount = parseUnits(config.guestHold.amount, config.token.decimals);
    const total = config.cycleA.captures
      .flat()
      .map((id) => config.captureItems.find((it) => it.id === id)!)
      .reduce((sum, it) => sum + parseUnits(it.amount, config.token.decimals), 0n);
    expect(total).toBeLessThanOrEqual(amount);
  });
});

describe("signers", () => {
  const local = { ...config.networks.anvil!, local: true };
  const remote = { ...config.networks.aevum!, local: false };

  it("uses anvil's public keys for the local address set", () => {
    expect(signerFor(local, config.accounts.demoGuest.local, "UNUSED").address).toBe(config.accounts.demoGuest.local);
  });

  it("refuses an env key that belongs to another address, without echoing the key", () => {
    const key = `0x${"11".repeat(32)}`;
    const env = { RELAYER_PRIVATE_KEY: key };
    expect(() => signerFor(remote, config.accounts.relayer.aevum, "RELAYER_PRIVATE_KEY", env)).toThrow(
      /RELAYER_PRIVATE_KEY does not belong/,
    );
    try {
      signerFor(remote, config.accounts.relayer.aevum, "RELAYER_PRIVATE_KEY", env);
    } catch (err) {
      expect(String(err)).not.toContain("11".repeat(32));
    }
  });

  it("accepts the env key that derives to the configured address", () => {
    const key = `0x${"22".repeat(32)}` as const;
    const address = privateKeyToAccount(key).address;
    expect(signerFor(remote, address, "K", { K: key }).address).toBe(address);
  });

  it("fails clearly when the key is missing", () => {
    expect(() => signerFor(remote, config.accounts.relayer.aevum, "RELAYER_PRIVATE_KEY", {})).toThrow(/missing/);
  });
});

describe("hold encodings", () => {
  const merchant = config.merchants[0]!.local.merchant;
  const ref = keccak256("0x01");

  it("holdIdOf matches abi.encode(merchant, merchantRef)", () => {
    expect(holdIdOf(merchant, ref)).toBe(
      keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [merchant, ref])),
    );
  });

  it("the authorization nonce changes with every term", () => {
    const id = holdIdOf(merchant, ref);
    const base = authorizationNonce(id, merchant, 1n, 100n);
    expect(authorizationNonce(id, merchant, 2n, 100n)).not.toBe(base);
    expect(authorizationNonce(id, merchant, 1n, 101n)).not.toBe(base);
    expect(authorizationNonce(holdIdOf(merchant, keccak256("0x02")), merchant, 1n, 100n)).not.toBe(base);
  });

  it("itemsHash depends on labels, amounts and order", () => {
    const a = { label: "A", amount: 1n };
    const b = { label: "B", amount: 2n };
    expect(itemsHash([a, b])).toBe(itemsHash([{ ...a }, { ...b }]));
    expect(itemsHash([a, b])).not.toBe(itemsHash([b, a]));
    expect(itemsHash([a])).not.toBe(itemsHash([{ label: "A", amount: 2n }]));
    expect(itemsHash([a])).not.toBe(itemsHash([{ label: "a", amount: 1n }]));
  });
});
