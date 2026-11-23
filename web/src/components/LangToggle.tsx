"use client";

import { useApp } from "@/lib/app-context";
import { LANGS } from "@/lib/i18n";

/**
 * EN / BM switch. The choice is kept in a cookie, so the next page load renders in it from the server. The accessible
 * name is the visible "EN" / "BM" (WCAG 2.5.3, label in name; ADR 0037); the full language name is the description.
 */
export function LangToggle() {
  const { lang, setLang, t } = useApp();
  return (
    <div className="lang" role="group" aria-label={t("nav.language")}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          title={t(l === "en" ? "lang.enName" : "lang.msName")}
          onClick={() => setLang(l)}
        >
          {t(l === "en" ? "lang.en" : "lang.ms")}
        </button>
      ))}
    </div>
  );
}
