"use client";

import { useApp } from "@/lib/app-context";
import { share } from "@/lib/format";
import { holdBarLabel, holdFigures } from "@/lib/hold-slip";

/**
 * The problem section: one hold drawn to scale with the demo amounts from config. The bar is the amount held; the
 * charged items fill it from the left and the rest is marked as coming back on its own.
 */
export function HoldSlip() {
  const { t, lang, config } = useApp();
  const { token, guestHold } = config;
  const { merchant, held, items, charged, back } = holdFigures(config);

  return (
    <figure className="slip" aria-labelledby="slip-caption">
      <div className="slip-head">
        <span>{t("home.slip.label", { merchant })}</span>
        <span className="slip-held">
          <span className="slip-k">{t("home.slip.held")}</span>
          <span className="amount">
            {held} <small>{token.symbol}</small>
          </span>
        </span>
      </div>
      <div className="slip-bar" role="img" aria-label={holdBarLabel({ charged, back }, { charged: t("home.slip.charged"), returns: t("home.slip.returns"), symbol: token.symbol })}>
        {items.map((it) => (
          <span key={it.id} className="seg seg-charged" style={{ width: `${share(it.amount, held, token.decimals) * 100}%` }} />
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

/**
 * The hero's product strip on a phone (ADR 0056): the same demo hold as the slip, cut to one line and one bar so it
 * fits on the first screen with the agent line and the main button. Desktop shows the device stage instead.
 */
export function HoldStrip() {
  const { t, config } = useApp();
  const { token } = config;
  const { merchant, held, charged, back, chargedShare } = holdFigures(config);
  return (
    <figure className="hero-strip" data-testid="hero-strip">
      <figcaption className="strip-head">
        <span className="strip-label">{t("home.strip.label", { merchant })}</span>
        <span className="strip-held amount">
          {held} <small>{token.symbol}</small>
        </span>
      </figcaption>
      <div
        className="strip-bar"
        role="img"
        aria-label={holdBarLabel({ charged, back }, { charged: t("home.slip.charged"), returns: t("home.slip.returns"), symbol: token.symbol })}
      >
        {/* Amount first: the row runs right to left, so text that does not fit wraps out of sight instead of being cut. */}
        <span className="strip-seg strip-charged" style={{ width: `${chargedShare * 100}%` }}>
          <span className="amount">{charged}</span>
          <span className="strip-word">{t("home.slip.charged")}</span>
        </span>
        <span className="strip-seg strip-back">
          <span className="amount">{back}</span>
          <span className="strip-word">{t("home.strip.back")}</span>
        </span>
      </div>
    </figure>
  );
}
