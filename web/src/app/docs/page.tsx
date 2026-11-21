"use client";

import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-context";
import type { MessageKey } from "@/lib/i18n";
import { NetworkTable } from "./NetworkTable";

const LIFECYCLE: [MessageKey, MessageKey][] = [
  ["docs.lifecycle.authorize", "docs.lifecycle.authorizeBody"],
  ["docs.lifecycle.capture", "docs.lifecycle.captureBody"],
  ["docs.lifecycle.release", "docs.lifecycle.releaseBody"],
  ["docs.lifecycle.expiry", "docs.lifecycle.expiryBody"],
];

/** `/docs`: how a hold works, agent mandates, the booking API, the SDK, the deployment and the demo's limits. */
export default function Docs() {
  const { t, config } = useApp();
  const { token, demoMandate, guestHold, web } = config;
  // The code samples point at this server once the page runs in a browser.
  const [origin, setOrigin] = useState("https://cagar.example");
  useEffect(() => setOrigin(window.location.origin), []);
  const listing = web.judgeListing;

  const http = `POST ${origin}/api/merchants/${listing}/book
→ 402 { quote, quoteSig, vault, chainId }

# place the hold the quote describes, then ask again:
POST ${origin}/api/merchants/${listing}/book
X-Cagar-Hold: <holdId>
→ 200 { ok: true, booking }`;

  const sdk = `import { createCagarClient } from "@cagar/sdk";

const cagar = createCagarClient({ baseUrl: "${origin}" });
const offer = await cagar.requestQuote("${listing}"); // 402 + signed quote
const { holdId } = await cagar.demoAuthorize("${listing}"); // gasless hold
const booking = await cagar.book("${listing}", holdId!); // 200`;

  const mandateRows: [MessageKey, string][] = [
    ["docs.mandates.maxPerHold", `${demoMandate.maxPerHold} ${token.symbol}`],
    ["docs.mandates.maxOpenExposure", `${demoMandate.maxOpenExposure} ${token.symbol}`],
    ["docs.mandates.maxHoldHours", t("docs.mandates.hours", { n: Math.round(demoMandate.maxHoldSeconds / 3600) })],
    ["docs.mandates.validDays", t("docs.mandates.days", { n: demoMandate.validDays })],
  ];

  return (
    <main className="shell docs">
      <header className="docs-head">
        <h1>{t("docs.title")}</h1>
        <p className="lede">{t("docs.lede")}</p>
      </header>

      <section aria-labelledby="d-life">
        <h2 id="d-life">{t("docs.lifecycle.title")}</h2>
        <ol className="lifecycle">
          {LIFECYCLE.map(([title, body]) => (
            <li key={title}>
              <h3>{t(title)}</h3>
              <p>{t(body)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="d-mandate">
        <h2 id="d-mandate">{t("docs.mandates.title")}</h2>
        <p>{t("docs.mandates.body")}</p>
        <dl className="kv">
          {mandateRows.map(([k, v]) => (
            <div key={k}>
              <dt>{t(k)}</dt>
              <dd className="amount">{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="d-api">
        <h2 id="d-api">{t("docs.api.title")}</h2>
        <p>{t("docs.api.body")}</p>
        <pre className="code" tabIndex={0}>
          <code>{http}</code>
        </pre>
      </section>

      <section aria-labelledby="d-sdk">
        <h2 id="d-sdk">{t("docs.sdk.title")}</h2>
        <p>{t("docs.sdk.body")}</p>
        <pre className="code" tabIndex={0}>
          <code>{sdk}</code>
        </pre>
      </section>

      <NetworkTable />

      <section aria-labelledby="d-limits">
        <h2 id="d-limits">{t("docs.limits.title")}</h2>
        <ul className="plain">
          <li>{t("docs.limits.testnet")}</li>
          <li>
            {t("docs.limits.duration", {
              minutes: Math.round(guestHold.holdSeconds / 60),
              days: Math.round(guestHold.realWorldHoldSeconds / 86400),
            })}
          </li>
          <li>{t("docs.limits.noRefund")}</li>
          <li>{t("docs.limits.immutable")}</li>
        </ul>
      </section>
    </main>
  );
}
