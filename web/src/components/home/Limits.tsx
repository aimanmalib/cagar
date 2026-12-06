"use client";

import { useApp } from "@/lib/app-context";
import { messages } from "@/lib/i18n";

/**
 * What Cagar does not do yet, from the README's Limitations (ADR 0048). The list is the `home.limits.items` object in
 * the locale files, in file order, so a limit is added or dropped there without touching code.
 */
export function Limits() {
  const { t, lang } = useApp();
  const items = (messages[lang] as { home: { limits: { items: Record<string, string> } } }).home.limits.items;
  return (
    <section aria-labelledby="limits-title" className="band limits">
      <div className="band-head">
        <h2 id="limits-title">{t("home.limits.title")}</h2>
        <p>{t("home.limits.body")}</p>
      </div>
      <ul className="limits-list">
        {Object.entries(items).map(([id, text]) => (
          <li key={id} data-testid={`limit-${id}`}>
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}
