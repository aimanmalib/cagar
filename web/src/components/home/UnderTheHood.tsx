"use client";

import Link from "next/link";
import { useApp } from "@/lib/app-context";

/**
 * What the judge path runs on (ADR 0032): the three contracts of this server's network with explorer links,
 * the SDK, and the docs page. Addresses come from the network config, so a fork or anvil shows its own.
 */
export function UnderTheHood() {
  const { t, config } = useApp();
  const net = config.network;
  const contracts = net?.contracts
    ? [
        ["HoldVault", net.contracts.holdVault],
        ["MandateBook", net.contracts.mandateBook],
        ["MerchantRegistry", net.contracts.merchantRegistry],
      ]
    : [];
  const explorer = net?.explorer?.replace(/\/+$/, "");
  return (
    <section aria-labelledby="hood-title" className="hood">
      <h2 id="hood-title" className="section-title">
        {t("home.hood.title")}
      </h2>
      <div className="hood-grid">
        <article className="hood-card hood-contracts">
          <h3>{t("home.hood.contracts.title")}</h3>
          <p>{t("home.hood.contracts.body")}</p>
          {contracts.length > 0 ? (
            <ul className="hood-addrs" data-testid="hood-contracts">
              {contracts.map(([name, addr]) => (
                <li key={name}>
                  <span className="hood-name">{name}</span>
                  {explorer ? (
                    <a className="hex" href={`${explorer}/address/${addr}`} rel="noreferrer">
                      {addr}
                    </a>
                  ) : (
                    <span className="hex">{addr}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("home.hood.contracts.none")}</p>
          )}
        </article>
        <article className="hood-card">
          <h3>{t("home.hood.sdk.title")}</h3>
          <p>{t("home.hood.sdk.body")}</p>
          <a className="hood-link" href={config.web.sdkUrl} rel="noreferrer">
            {t("home.hood.sdk.cta")}
          </a>
        </article>
        <article className="hood-card">
          <h3>{t("home.hood.docs.title")}</h3>
          <p>{t("home.hood.docs.body")}</p>
          <Link className="hood-link" href="/docs" prefetch={false}>
            {t("home.hood.docs.cta")}
          </Link>
        </article>
      </div>
    </section>
  );
}
