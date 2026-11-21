"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";

/** The three judge-path steps, in the order they depend on each other. */
export function JudgeSteps() {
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
    },
    { id: "host", href: "/host", title: t("home.steps.host.title"), body: t("home.steps.host.body"), cta: t("home.steps.host.cta") },
    {
      id: "agent",
      href: "/agent",
      title: t("home.steps.agent.title"),
      body: t("home.steps.agent.body", { maxPerHold: demoMandate.maxPerHold, symbol: token.symbol }),
      cta: t("home.steps.agent.cta"),
    },
  ];
  return (
    <section aria-labelledby="steps-title" className="steps">
      <h2 id="steps-title" className="section-title">
        {t("home.steps.title")}
      </h2>
      <ol>
        {steps.map((s, i) => (
          <li key={s.id} className={`step step-${s.id}`}>
            <span className="step-n" aria-hidden="true">
              {i + 1}
            </span>
            <div className="step-text">
              <h3>{s.title}</h3>
              <p>{s.body}</p>
              {s.id === "agent" && <p className="tagline">{t("home.tagline")}</p>}
            </div>
            <Link className="btn" href={s.href} prefetch={false}>
              {s.cta}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
