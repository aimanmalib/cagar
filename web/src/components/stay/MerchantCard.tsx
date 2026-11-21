"use client";

import { CheckIcon, WarnIcon } from "@/components/Icons";
import type { MerchantView } from "@/lib/api";
import { useApp } from "@/lib/app-context";

/** The payee check (PRD D12): the listing's name next to what MerchantRegistry says about its address. */
export function MerchantCard({ name, demo, view, failed }: { name: string; demo: boolean; view: MerchantView | null; failed: boolean }) {
  const { t } = useApp();
  let badge: { cls: string; text: string; detail: string };
  if (view?.verified) badge = { cls: "ok", text: t("stay.merchant.verified"), detail: t("stay.merchant.verifiedBody", { name: view.nameOnChain ?? name }) };
  else if (view && !view.registered) badge = { cls: "bad", text: t("stay.merchant.unverified"), detail: t("stay.merchant.unregistered") };
  else if (view && !view.active) badge = { cls: "bad", text: t("stay.merchant.unverified"), detail: t("stay.merchant.inactive") };
  else if (view) badge = { cls: "bad", text: t("stay.merchant.unverified"), detail: t("stay.merchant.renamed", { name: view.nameOnChain ?? "" }) };
  else if (failed) badge = { cls: "warn", text: t("stay.merchant.unverified"), detail: t("stay.merchant.failed") };
  else badge = { cls: "wait", text: t("stay.merchant.checking"), detail: "" };

  return (
    <section className="card merchant" aria-labelledby="merchant-name">
      <div className="merchant-top">
        <span className="kicker">{t("stay.merchant.label")}</span>
        {demo && <span className="tag">{t("stay.merchant.demo")}</span>}
      </div>
      <h2 id="merchant-name">{name}</h2>
      <p className={`badge badge-${badge.cls}`} role="status" data-testid="merchant-badge">
        {badge.cls === "ok" ? <CheckIcon /> : badge.cls === "wait" ? null : <WarnIcon />}
        <span>{badge.text}</span>
      </p>
      {badge.detail && <p className="merchant-detail">{badge.detail}</p>}
      {view && (
        <p className="merchant-addr">
          <span className="muted">{t("stay.merchant.address")}</span> <code className="hex">{view.address}</code>
        </p>
      )}
    </section>
  );
}
