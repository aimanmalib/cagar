import { describe, expect, it } from "vitest";
import { translate, type MessageKey, type Vars } from "./i18n";
import { failureText, walletFailure } from "./relay-errors";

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
