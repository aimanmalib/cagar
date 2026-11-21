import type { ApiFailure } from "./api";
import type { MessageKey, Vars } from "./i18n";

type T = (key: MessageKey, vars?: Vars) => string;

const CODES = ["rate_limited", "demo_off", "hold_exists", "in_flight", "daily_limit", "relayer_out_of_gas", "unavailable", "bad_request", "not_found", "user_rejected", "tx_reverted", "tx_reverted_host", "merchant_out_of_gas",
  "owner_out_of_gas", "not_demo", "busy", "unknown_mandate", "other_agent"] as const;
const REVERTS = [
  "UnknownMerchant", "MerchantInactive", "HoldExists", "ZeroAmount", "HoldExpired", "HoldClosed",
  "NotCaptureKey", "ExceedsRemaining", "UnknownHold", "HoldNotExpired",
  "MandateRevoked", "MandateExpired", "AgentMismatch", "MerchantNotAllowed", "OverPerHoldCap", "HoldTooLong", "OverExposureCap",
  "BadQuoteSig", "QuoteExpired",
] as const;

/**
 * One plain sentence for a refusal from the API or the wallet, in the page's language (PRD D12: plain language
 * plus the contract error name). The server's own English message is never shown, so Malay pages stay Malay.
 */
export function failureText(t: T, f: Pick<ApiFailure, "error" | "revert">): string {
  if (f.revert) {
    const known = (REVERTS as readonly string[]).includes(f.revert);
    const plain = known ? t(`errors.revert.${f.revert as (typeof REVERTS)[number]}`) : t("errors.revert.other");
    return t("errors.withName", { text: plain, name: f.revert });
  }
  if ((CODES as readonly string[]).includes(f.error)) return t(`errors.code.${f.error as (typeof CODES)[number]}`);
  return t("errors.code.generic");
}

/** Wallet errors: a cancelled request reads as such; anything else is a generic failure. */
export function walletFailure(e: unknown): Pick<ApiFailure, "error"> {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return { error: /reject|denied|cancel/i.test(text) ? "user_rejected" : "generic" };
}
