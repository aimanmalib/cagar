"use client";

import { useApp } from "@/lib/app-context";
import { messages } from "@/lib/i18n";

type Item = { q: string; a: string };

/**
 * Questions a judge asks first, answered from the README and docs. The list is the `home.faq.items` object in the
 * locale files, in file order, so a question is added or removed there without touching code.
 */
export function Faq() {
  const { t, lang } = useApp();
  const items = (messages[lang] as { home: { faq: { items: Record<string, Item> } } }).home.faq.items;
  return (
    <section aria-labelledby="faq-title" className="band faq">
      <div className="band-head">
        <h2 id="faq-title">{t("home.faq.title")}</h2>
      </div>
      <div className="faq-list">
        {Object.entries(items).map(([id, item]) => (
          <details key={id} data-testid={`faq-${id}`}>
            <summary>
              <span>{item.q}</span>
              <svg className="faq-sign" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 12h14" />
                <path className="faq-sign-v" d="M12 5v14" />
              </svg>
            </summary>
            <p>{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
