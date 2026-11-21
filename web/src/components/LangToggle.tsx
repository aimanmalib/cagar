"use client";

import { useApp } from "@/lib/app-context";
import { LANGS } from "@/lib/i18n";

/** EN / BM switch. The choice is kept in a cookie, so the next page load renders in it from the server. */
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
          aria-label={t(l === "en" ? "lang.enName" : "lang.msName")}
          onClick={() => setLang(l)}
        >
          {t(l === "en" ? "lang.en" : "lang.ms")}
        </button>
      ))}
    </div>
  );
}
