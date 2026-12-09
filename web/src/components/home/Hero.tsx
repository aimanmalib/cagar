"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";
import { GitHubIcon } from "../Icons";
import { sentences } from "@/lib/sentences";
import { DeviceStage } from "./DeviceStage";
import { HoldStrip } from "./HoldSlip";
import type { LiveStatus } from "./useLiveCounts";

/** The forge test behind the hero's stolen-key line (ADR 0055); the figures are home.measured in the locale files. */
const PROOF_TEST = "contracts/test/compare/BudgetVsMandate.t.sol";

/**
 * The hero: the promise in three short sentences set as three lines that come in once, on a phone the demo hold as one
 * strip (ADR 0056), the lede, the two ways in
 * (place a deposit, or read the judge path), the agent line with its measured stolen-key totals under it (ADR 0055), the slides and the source (web.deckUrl, web.repoUrl; ADR 0048), one live
 * line from the indexer, and the product in its device frames.
 */
export function Hero({ status, holds, block }: { status: LiveStatus; holds: number; block: number | null }) {
  const { t, config } = useApp();
  const proof = t("home.hero.proof", {
    budget: t("home.measured.budget.value"),
    mandate: t("home.measured.mandate.value"),
    symbol: config.token.symbol,
  });
  // One line per sentence; a title without sentence breaks stays one line.
  const lines = sentences(t("home.title"));
  const live = status === "ada" && block !== null;
  return (
    <section className="hero" aria-labelledby="hero-title">
      <h1 id="hero-title" className="hero-title">
        {lines.map((line, i) => (
          <span key={i} className="hero-line" style={{ animationDelay: `${i * 140}ms` }}>
            {line}{" "}
          </span>
        ))}
      </h1>
      <div className="hero-body">
        <div className="hero-text">
          <HoldStrip />
          <p className="hero-lede">{t("home.lede")}</p>
          <p className="hero-agent" data-testid="hero-agent">
            {sentences(t("home.hero.agent")).map((line, i) => (
              <span key={i}>{line} </span>
            ))}
          </p>
          <p className="hero-proof" data-testid="hero-proof">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V8a4 4 0 0 1 8 0v3" />
            </svg>
            <a href={`${config.web.repoUrl}/blob/main/${PROOF_TEST}`} rel="noopener">
              {proof}
            </a>
          </p>
          <div className="actions">
            <Link className="btn btn-lg" href={`/stay/${encodeURIComponent(config.web.judgeListing)}`} prefetch={false}>
              {t("home.hero.start")}
            </Link>
            <a className="btn btn-lg btn-line" href="#steps-title">
              {t("home.hero.path")}
            </a>
          </div>
          <p className="hero-links">
            <a href={config.web.deckUrl} rel="noopener">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="13" rx="2" />
                <path d="M12 17v4M8 21h8" strokeLinecap="round" />
              </svg>
              {t("home.hero.deck")}
            </a>
            <a href={config.web.repoUrl} rel="noopener">
              <GitHubIcon />
              {t("home.hero.source")}
            </a>
          </p>
          <p className="pulse-line" data-live={live ? "on" : "off"}>
            <span className="pulse" aria-hidden="true" />
            <span>
              {live
                ? t("home.hero.live", { holds, block: block.toLocaleString("en-US") })
                : status === "ralat"
                  ? t("home.live.error")
                  : status === "kosong"
                    ? t("home.live.empty")
                    : t("home.counts.loading")}
            </span>
          </p>
        </div>
        <DeviceStage />
      </div>
    </section>
  );
}
