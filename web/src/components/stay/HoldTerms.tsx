"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import { clockTime } from "@/lib/format";

/**
 * What the guest authorizes (PRD D12): amount, duration, and the one sentence that matters, "You can be charged
 * at most X. Anything not captured returns at HH:MM." Before the hold exists the time is now + hold length.
 */
export function HoldTerms({ expiresAt }: { expiresAt: number | null }) {
  const { t, lang, config } = useApp();
  const { token, guestHold } = config;
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // Client clock only (the server render has no visitor time zone); refresh each minute while waiting.
    setNow(Math.floor(Date.now() / 1000));
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 60_000);
    return () => clearInterval(id);
  }, []);
  const ends = expiresAt ?? (now === null ? null : now + guestHold.holdSeconds);
  const time = ends === null ? "--:--" : clockTime(ends, lang);

  return (
    <section className="card terms" aria-labelledby="terms-title">
      <h2 id="terms-title" className="card-title">{t("stay.terms.title")}</h2>
      <dl className="terms-grid">
        <div>
          <dt>{t("stay.terms.hold")}</dt>
          <dd className="amount terms-amount">
            {guestHold.amount} <small>{token.symbol}</small>
          </dd>
        </div>
        <div>
          <dt>{t("stay.terms.duration")}</dt>
          <dd>{t("stay.terms.minutes", { n: Math.round(guestHold.holdSeconds / 60) })}</dd>
        </div>
        <div>
          <dt>{t("stay.terms.returnsAt")}</dt>
          <dd>{time}</dd>
        </div>
        <div>
          <dt>{t("stay.terms.gas")}</dt>
          <dd>{t("stay.terms.gasFree")}</dd>
        </div>
      </dl>
      <p className="terms-max" data-testid="terms-max">
        {t("stay.terms.max", { amount: guestHold.amount, symbol: token.symbol, time })}
      </p>
      {expiresAt === null && <p className="muted terms-note">{t("stay.terms.estimate")}</p>}
    </section>
  );
}
