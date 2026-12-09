import { describe, expect, it } from "vitest";
import { translate, type MessageKey, type Vars } from "./i18n";
import { demoBusyText, failureText, offerAnother, walletFailure } from "./relay-errors";

const en = (key: MessageKey, vars?: Vars) => translate("en", key, vars);
const ms = (key: MessageKey, vars?: Vars) => translate("ms", key, vars);

describe("walletFailure", () => {
  it("reads a cancelled request as user_rejected", () => {
    const e = Object.assign(new Error("User rejected the request."), { name: "UserRejectedRequestError" });
    expect(walletFailure(e)).toEqual({ error: "user_rejected" });
  });

  it("finds MetaMask's duplicate-RPC refusal buried in the cause chain", () => {
    const inner = { code: -32602, message: "Request for method 'wallet_addEthereumChain' on https://rpc-test.qday.info failed: same RPC endpoint as existing network for chain 0xabe5 ('Aevum')" };
    const e = new Error("An internal error was received.", { cause: { data: { cause: inner } } });
    expect(walletFailure(e)).toEqual({ error: "duplicate_rpc" });
  });

  it("falls back to generic, also for things that are not errors", () => {
    expect(walletFailure(new Error("boom"))).toEqual({ error: "generic" });
    expect(walletFailure(undefined)).toEqual({ error: "generic" });
    expect(walletFailure("timeout")).toEqual({ error: "generic" });
  });
});

describe("failureText", () => {
  it("gives every wallet and network failure a sentence in the page's language, never the server's English", () => {
    for (const error of ["unavailable", "user_rejected", "duplicate_rpc", "generic"]) {
      const a = failureText(en, { error });
      const b = failureText(ms, { error, message: "ECONNREFUSED 127.0.0.1:8545" } as never);
      expect(a).toBe(en(`errors.code.${error}` as MessageKey));
      expect(b).toBe(ms(`errors.code.${error}` as MessageKey));
      expect(b).not.toBe(a);
      expect(b).not.toContain("ECONNREFUSED");
    }
  });

  it("names the contract error next to the plain text", () => {
    expect(failureText(ms, { error: "simulation_failed", revert: "OverPerHoldCap" })).toContain("OverPerHoldCap");
    expect(failureText(en, { error: "x", revert: "NoSuchError" })).toContain("NoSuchError");
  });

  it("maps an unknown code to the generic sentence", () => {
    expect(failureText(en, { error: "something_new" })).toBe(en("errors.code.generic"));
  });
});

describe("demo guest busy (ADR 0054)", () => {
  const retryAt = "2026-12-09T03:07:00.000Z";
  it("quotes the server's real retry time and minutes, in both languages, never a guessed few hours", () => {
    for (const [t, lang] of [[en, "en"], [ms, "ms"]] as const) {
      const text = failureText(t, { error: "demo_guest_low", retryAt, retrySeconds: 361 }, lang);
      expect(text).toContain("7 min");
      expect(text).toMatch(/\d{2}[.:]07/);
      expect(text).not.toMatch(/few hours|beberapa jam/);
      expect(demoBusyText(t, { retryAt, retrySeconds: 361 }, lang)).toBe(text);
    }
  });

  it("points to the agent console and the film instead of a dead end, with or without a time (X1)", () => {
    for (const [t, word] of [[en, "agent console"], [ms, "konsol ejen"]] as const) {
      expect(failureText(t, { error: "demo_guest_low", retryAt, retrySeconds: 361 })).toContain(word);
      expect(failureText(t, { error: "demo_guest_low", retryAt: null })).toContain(word);
    }
    expect(failureText(en, { error: "demo_guest_low", retryAt: null })).toContain("film");
    expect(failureText(ms, { error: "demo_guest_low", retryAt: null })).toContain("filem");
  });

  it("says the wallet is being refilled, with no time, when the server gives none", () => {
    expect(failureText(en, { error: "demo_guest_low", retryAt: null })).toBe(en("errors.code.demo_guest_refill"));
    expect(failureText(ms, { error: "demo_guest_low" })).toBe(ms("errors.code.demo_guest_refill"));
  });

  it("offers another hold only when the demo guest can cover one", () => {
    expect(offerAnother({ ready: false, retryAt, retrySeconds: 60 })).toBe(false);
    expect(offerAnother({ ready: true, retryAt: null, retrySeconds: null })).toBe(true);
    expect(offerAnother(null)).toBe(true);
  });
});
