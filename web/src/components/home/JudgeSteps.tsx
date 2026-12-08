"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { StaticImageData } from "next/image";
import { useApp } from "@/lib/app-context";
import agentShot from "./shots/agent.webp";
import guestShot from "./shots/guest.webp";
import hostShot from "./shots/host.webp";

/** A crop of the real screen each step leads to (tools/step-shots.py); static imports give hashed URLs. Loaded eagerly so
 * no step shows an empty box while the page scrolls (ADR 0053). */
const SHOTS: Record<string, StaticImageData> = { guest: guestShot, host: hostShot, agent: agentShot };

/** The three judge-path steps, in the order they depend on each other (the guide says step 2 charges step 1's hold, so they are numbered). */
export function JudgeSteps({ children }: { children?: ReactNode }) {
  const { t, config } = useApp();
  const { token, guestHold, demoMandate, merchants, web } = config;
  const merchant = merchants.find((m) => m.id === web.judgeListing)!;
  const steps = [
    {
      id: "guest",
      href: `/stay/${encodeURIComponent(merchant.id)}`,
      title: t("home.steps.guest.title"),
      body: t("home.steps.guest.body", { amount: guestHold.amount, symbol: token.symbol, merchant: merchant.displayName }),
      cta: t("home.steps.guest.cta"),
      shot: t("home.steps.guest.shot"),
    },
    {
      id: "host",
      href: "/host",
      title: t("home.steps.host.title"),
      body: t("home.steps.host.body"),
      cta: t("home.steps.host.cta"),
      shot: t("home.steps.host.shot"),
    },
    {
      id: "agent",
      href: "/agent",
      title: t("home.steps.agent.title"),
      body: t("home.steps.agent.body", { maxPerHold: demoMandate.maxPerHold, symbol: token.symbol }),
      cta: t("home.steps.agent.cta"),
      shot: t("home.steps.agent.shot"),
    },
  ];
  return (
    <section aria-labelledby="steps-title" className="band how">
      <div className="band-head">
        <h2 id="steps-title">{t("home.steps.title")}</h2>
        {children}
      </div>
      <ol className="path">
        {steps.map((s, i) => (
          <li key={s.id} className={`step step-${s.id}`}>
            <span className="step-n" aria-hidden="true">
              {i + 1}
            </span>
            <div className="step-text">
              <h3>{s.title}</h3>
              <p>{s.body}</p>
              {s.id === "agent" && <p className="tagline">{t("home.tagline")}</p>}
              <Link className="btn btn-line" href={s.href} prefetch={false}>
                {s.cta}
              </Link>
            </div>
            <img
              className="step-shot"
              src={SHOTS[s.id].src}
              width={SHOTS[s.id].width}
              height={SHOTS[s.id].height}
              alt={s.shot}
              loading="eager"
              decoding="async"
            />
          </li>
        ))}
      </ol>
    </section>
  );
}
