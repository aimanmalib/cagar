"use client";

import { useApp } from "@/lib/app-context";
import { addAmounts, share, subAmounts } from "@/lib/format";

/**
 * The hero: one hold drawn to scale with the demo amounts from config. The bar is the amount held; the
 * charged items fill it from the left and the rest is marked as coming back on its own.
 */
export function HoldSlip() {
  const { t, lang, config } = useApp();
  const { token, guestHold, captureItems, web, merchants } = config;
  const merchant = merchants.find((m) => m.id === web.judgeListing)!;
  const held = guestHold.amount;
  // The demo charge items, as many as fit in the hold.
  const items: typeof captureItems = [];
  for (const it of captureItems) {
    const next = addAmounts([...items.map((i) => i.amount), it.amount], token.decimals);
    if (share(next, held, token.decimals) <= 1) items.push(it);
  }
  const charged = addAmounts(items.map((i) => i.amount), token.decimals);
  const back = subAmounts(held, charged, token.decimals);

  return (
    <figure className="slip" aria-labelledby="slip-caption">
      <div className="slip-head">
        <span>{t("home.slip.label", { merchant: merchant.displayName })}</span>
        <span className="slip-held">
          <span className="slip-k">{t("home.slip.held")}</span>
          <span className="amount">
            {held} <small>{token.symbol}</small>
          </span>
        </span>
      </div>
      <div className="slip-bar" role="img" aria-label={`${t("home.slip.charged")} ${charged}, ${t("home.slip.returns")} ${back} ${token.symbol}`}>
        {items.map((it, i) => (
          <span
            key={it.id}
            className="seg seg-charged"
            style={{ width: `${share(it.amount, held, token.decimals) * 100}%`, animationDelay: `${300 + i * 260}ms` }}
          />
        ))}
        <span className="seg seg-back" />
      </div>
      <div className="slip-rows">
        <div className="slip-col">
          <span className="slip-k slip-k-charged">{t("home.slip.charged")}</span>
          <ul>
            {items.map((it) => (
              <li key={it.id}>
                <span>{it.label[lang]}</span>
                <span className="amount">{it.amount}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="slip-col slip-col-back">
          <span className="slip-k slip-k-back">{t("home.slip.returns")}</span>
          <span className="amount slip-back">
            {back} <small>{token.symbol}</small>
          </span>
          <span className="slip-note">{t("home.slip.returnsWhen")}</span>
        </div>
      </div>
      <figcaption id="slip-caption">
        {t("home.slip.caption", {
          minutes: Math.round(guestHold.holdSeconds / 60),
          days: Math.round(guestHold.realWorldHoldSeconds / 86400),
        })}
      </figcaption>
    </figure>
  );
}
