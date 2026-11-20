import { describe as group, expect, it } from "vitest";
import { describe, isPublicAddress, triage, type Finding } from "./leaks";

const finding = (Secret: string, RuleID = "generic-api-key"): Finding => ({
  RuleID,
  File: "config/cagar.json",
  StartLine: 9,
  Commit: "0123456789abcdef0123",
  Secret,
});

// Anvil's well-known first account: public, EIP-55 checksummed.
const ADDRESS = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

group("isPublicAddress", () => {
  it("lets a checksummed 20-byte address through", () => {
    expect(isPublicAddress(finding(ADDRESS))).toBe(true);
  });

  it("reports a 32-byte value, which could be a private key", () => {
    expect(isPublicAddress(finding(`0x${"ab".repeat(16)}${"Cd".repeat(16)}`))).toBe(false);
  });

  it("reports an address with a broken checksum", () => {
    expect(isPublicAddress(finding(ADDRESS.replace("Fd6e", "fd6e")))).toBe(false);
  });

  it("reports single-case hex, which carries no checksum", () => {
    expect(isPublicAddress(finding(ADDRESS.toLowerCase()))).toBe(false);
    expect(isPublicAddress(finding(`0x${ADDRESS.slice(2).toUpperCase()}`))).toBe(false);
  });

  it("reports an address found by any other rule", () => {
    expect(isPublicAddress(finding(ADDRESS, "private-key"))).toBe(false);
  });

  it("reports an address with text around it", () => {
    expect(isPublicAddress(finding(`${ADDRESS}00`))).toBe(false);
    expect(isPublicAddress(finding(ADDRESS.slice(2)))).toBe(false);
  });
});

group("triage", () => {
  it("splits leaks from public addresses and never prints the value", () => {
    const leak = finding("sk-ant-api03-not-a-real-key-but-shaped-like-one", "anthropic-api-key");
    const { leaks, addresses } = triage([finding(ADDRESS), leak]);
    expect(addresses).toHaveLength(1);
    expect(leaks).toEqual([leak]);
    expect(describe(leak)).not.toContain(leak.Secret);
    expect(describe(leak)).toBe("anthropic-api-key config/cagar.json:9 commit 0123456789ab");
  });
});
