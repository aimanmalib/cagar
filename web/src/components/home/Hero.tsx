"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";
import { GitHubIcon } from "../Icons";
import { sentences } from "@/lib/sentences";
import { DeviceStage } from "./DeviceStage";
import type { LiveStatus } from "./useLiveCounts";

/**
 * The hero: the promise in three short sentences set as three lines that come in once, the lede, the two ways in
 * (place a deposit, or read the judge path), the slides and the source (web.deckUrl, web.repoUrl; ADR 0048), one live
 * line from the indexer, and the product in its device frames.
 */
export function Hero({ status, holds, block }: { status: LiveStatus; holds: number; block: number | null }) {
  const { t, config } = useApp();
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
          <p className="hero-lede">{t("home.lede")}</p>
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
