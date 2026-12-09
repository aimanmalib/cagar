"use client";

import Link from "next/link";
import type { MerchantView } from "@/lib/api";
import { useApp } from "@/lib/app-context";
import { clockTime } from "@/lib/format";
import { demoBusyText, failureText, offerAnother, walletFailure } from "@/lib/relay-errors";
import { usePoll } from "@/lib/usePoll";
import { DemoBusyLinks } from "./DemoBusyLinks";
import { HoldTerms } from "./HoldTerms";
import { MerchantCard } from "./MerchantCard";
import { Timeline } from "./Timeline";
import { useDemoStatus } from "./useDemoStatus";
import { useHoldFlow } from "./useHoldFlow";
import { WalletPay } from "./WalletPay";

/** `/stay/<listing>`: the guest checkout (PRD D7, D12; ADR 0012). */
export function Checkout({ listing }: { listing: string }) {
  const { t, lang, config } = useApp();
  const { token, guestHold, web, network } = config;
  const m = config.merchants.find((x) => x.id === listing)!;
  const merchant = usePoll<MerchantView>(`/api/merchants/${encodeURIComponent(listing)}`, web.statusPollSeconds);
  const view = merchant.data?.ok ? merchant.data : null;
  const { phase, startDemo, startWallet, reset } = useHoldFlow(web.txPollSeconds);

  const deployed = Boolean(network?.contracts);
  const canHold = deployed && view?.verified === true;
  const busy = phase.step === "signing" || phase.step === "sending" || phase.step === "submitted";
  const locked = !canHold || busy || phase.step === "confirmed";
  const demo = useDemoStatus(phase.step === "confirmed");

  return (
    <main className="shell stay">
      <header className="stay-head">
        <p className="kicker">{t("stay.eyebrow")}</p>
        <h1>{t("stay.title", { merchant: m.displayName })}</h1>
        <p className="lede">{t("stay.lede")}</p>
      </header>

      <div className="stay-grid">
        <div className="stay-col">
          <MerchantCard name={m.displayName} demo={m.demo} view={view} failed={merchant.failed} />
          <HoldTerms expiresAt={phase.step === "confirmed" ? phase.expiresAt : null} />
        </div>

        <div className="stay-col">
          {phase.step === "confirmed" ? (
            <section className="card done" aria-live="polite" data-testid="hold-done">
              <h2 className="card-title">{t("stay.done.title")}</h2>
              <p>
                {t("stay.done.body", {
                  amount: guestHold.amount,
                  symbol: token.symbol,
                  merchant: m.displayName,
                  time: phase.expiresAt ? clockTime(phase.expiresAt, lang) : "--:--",
                })}
              </p>
              <div className="done-actions">
                <Link className="btn" href={`/r/${phase.holdId}`} prefetch={false}>{t("stay.done.receipt")}</Link>
                <Link className="btn btn-quiet" href={`/host?m=${encodeURIComponent(listing)}`} prefetch={false}>{t("stay.done.host")}</Link>
                {offerAnother(demo) && <button type="button" className="link-btn" onClick={reset}>{t("stay.done.again")}</button>}
              </div>
              {demo && !offerAnother(demo) && (
                <>
                  <p className="muted" data-testid="demo-busy">{demoBusyText(t, demo, lang)}</p>
                  <DemoBusyLinks />
                </>
              )}
            </section>
          ) : (
            <section className="card pay" aria-labelledby="pay-title">
              <h2 id="pay-title" className="card-title">{t("stay.pay.title")}</h2>
              {!deployed && <p className="note-warn">{t("stay.pay.noContracts")}</p>}
              {deployed && view && !view.verified && <p className="note-warn">{t("stay.pay.unverified")}</p>}
              <div className="pay-option pay-demo">
                <h3>{t("stay.pay.demo")}</h3>
                <p className="muted">{t("stay.pay.demoBody")}</p>
                <button type="button" className="btn" disabled={locked} onClick={() => void startDemo(listing)} data-testid="use-demo">
                  {busy ? t("stay.pay.busy") : t("stay.pay.demo")}
                </button>
              </div>
              <WalletPay merchant={view?.address ?? null} disabled={locked} onSign={(sign) => void startWallet(sign, walletFailure)} />
              {phase.step === "failed" && (
                <p className="note-bad" role="alert" data-testid="hold-error">
                  {failureText(t, phase.failure, lang)}
                </p>
              )}
              {phase.step === "failed" && phase.failure.error === "demo_guest_low" && <DemoBusyLinks />}
            </section>
          )}
          <Timeline phase={phase} />
        </div>
      </div>
    </main>
  );
}
