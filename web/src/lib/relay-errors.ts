import type { ApiFailure, RelayStatus } from "./api";
import { clockTime } from "./format";
import type { MessageKey, Vars } from "./i18n";

type T = (key: MessageKey, vars?: Vars) => string;

const CODES = ["rate_limited", "demo_off", "hold_exists", "in_flight", "daily_limit", "relayer_out_of_gas", "unavailable", "bad_request", "not_found", "user_rejected", "tx_reverted", "tx_reverted_host", "merchant_out_of_gas",
  "owner_out_of_gas", "not_demo", "busy", "unknown_mandate", "other_agent", "duplicate_rpc", "demo_guest_low", "limit_no_recording"] as const;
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
export function failureText(t: T, f: Pick<ApiFailure, "error" | "revert" | "retryAt" | "retrySeconds">, lang = "en"): string {
  if (f.error === "demo_guest_low") return demoBusyText(t, f, lang);
  if (f.revert) {
    const known = (REVERTS as readonly string[]).includes(f.revert);
    const plain = known ? t(`errors.revert.${f.revert as (typeof REVERTS)[number]}`) : t("errors.revert.other");
    return t("errors.withName", { text: plain, name: f.revert });
  }
  if ((CODES as readonly string[]).includes(f.error)) return t(`errors.code.${f.error as (typeof CODES)[number]}`);
  return t("errors.code.generic");
}

/**
 * The demo guest cannot cover a hold (ADR 0054): name the real time the next one is free, from the server's
 * `retryAt`, or say it is being refilled when no open hold brings it back. Never a guessed "few hours".
 */
export function demoBusyText(t: T, f: Pick<ApiFailure, "retryAt" | "retrySeconds">, lang: string): string {
  const at = f.retryAt ? Date.parse(f.retryAt) : NaN;
  if (Number.isNaN(at)) return t("errors.code.demo_guest_refill");
  const minutes = Math.max(1, Math.ceil((f.retrySeconds ?? 0) / 60));
  return t("errors.code.demo_guest_low", { time: clockTime(Math.floor(at / 1000), lang), minutes: String(minutes) });
}

/** "Place another hold" is offered only when the server says the demo guest can cover one (unknown = offered). */
export function offerAnother(status: RelayStatus["demo"] | undefined): boolean {
  return status?.ready !== false;
}

/**
 * Wallet errors: a cancelled request reads as such; a wallet that refuses to add Aevum because another saved
 * network already uses the same RPC address says so (MetaMask hides that reason in `cause`); anything else is generic.
 */
export function walletFailure(e: unknown): Pick<ApiFailure, "error"> {
  const text = errorText(e);
  if (/same RPC endpoint as existing network/i.test(text)) return { error: "duplicate_rpc" };
  return { error: /reject|denied|cancel/i.test(text) ? "user_rejected" : "generic" };
}

/** Name, message and the nested causes of a wallet error, joined (wallets often bury the reason a level or two down). */
function errorText(e: unknown, depth = 0): string {
  if (e === null || e === undefined || depth > 5) return "";
  if (typeof e !== "object") return String(e);
  const o = e as { name?: unknown; message?: unknown; details?: unknown; cause?: unknown; data?: unknown };
  const own = [o.name, o.message, o.details].filter((v): v is string => typeof v === "string" && v !== "");
  return [...own, errorText(o.cause, depth + 1), errorText(o.data, depth + 1)].filter(Boolean).join(" | ");
}
