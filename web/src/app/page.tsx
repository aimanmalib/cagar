"use client";

import { HoldSlip } from "@/components/home/HoldSlip";
import { JudgeGuide } from "@/components/home/JudgeGuide";
import { JudgeSteps } from "@/components/home/JudgeSteps";
import { LiveCounts } from "@/components/home/LiveCounts";
import { UnderTheHood } from "@/components/home/UnderTheHood";
import { useApp } from "@/lib/app-context";

/** `/`: the judge path (PRD D12): what Cagar does, three steps, live counts from the indexer, and what it runs on. */
export default function Home() {
  const { t } = useApp();
  return (
    <main className="shell home">
      <section className="hero">
        <div className="hero-text">
          <h1>{t("home.title")}</h1>
          <p className="lede">{t("home.lede")}</p>
        </div>
        <HoldSlip />
      </section>
      <JudgeGuide />
      <JudgeSteps />
      <LiveCounts />
      <UnderTheHood />
    </main>
  );
}
