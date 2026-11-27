"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";
import { DeviceStage } from "./DeviceStage";
import type { LiveStatus } from "./useLiveCounts";

/**
 * The hero: the promise in three short sentences set as three lines that come in once, the lede, the two ways in
 * (place a deposit, or read the judge path), one live line from the indexer, and the product in its device frames.
 */
export function Hero({ status, holds, block }: { status: LiveStatus; holds: number; block: number | null }) {
  const { t, config } = useApp();
  // One line per sentence; a title without sentence breaks stays one line.
  const lines = t("home.title").split(/(?<=[.!?])\s+/);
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
