"use client";

import { Demo } from "@/components/home/Demo";
import { Faq } from "@/components/home/Faq";
import { Hero } from "@/components/home/Hero";
import { HoldSlip } from "@/components/home/HoldSlip";
import { JudgeGuide } from "@/components/home/JudgeGuide";
import { JudgeSteps } from "@/components/home/JudgeSteps";
import { Limits } from "@/components/home/Limits";
import { LiveCounts } from "@/components/home/LiveCounts";
import { Measured } from "@/components/home/Measured";
import { UnderTheHood } from "@/components/home/UnderTheHood";
import { useLiveCounts } from "@/components/home/useLiveCounts";
import { useApp } from "@/lib/app-context";

/**
 * `/`: the judge path (PRD D12), told in order (ADR 0039): the promise with the product in device frames, the problem
 * and one hold drawn to scale, the demo video and the two ways to try it (ADR 0049, 0053), the three steps with the
 * guide, the measured attack totals, the live counts, what it runs on, what it does not do yet (ADR 0048), and
 * questions.
 */
export default function Home() {
  const { t } = useApp();
  const { status, counts } = useLiveCounts();
  return (
    <main className="shell home">
      <Hero status={status} holds={counts?.holds ?? 0} block={counts?.indexedBlock ?? null} />
      <section aria-labelledby="problem-title" className="band problem">
        <div className="band-head">
          <h2 id="problem-title">{t("home.problem.title")}</h2>
          <p>{t("home.problem.body")}</p>
        </div>
        <HoldSlip />
      </section>
      <Demo />
      <JudgeSteps>
        <JudgeGuide />
      </JudgeSteps>
      <Measured />
      <LiveCounts status={status} counts={counts} />
      <UnderTheHood />
      <Limits />
      <Faq />
    </main>
  );
}
