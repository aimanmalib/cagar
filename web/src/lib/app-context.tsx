"use client";

import type { PublicConfig } from "@cagar/server";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { LANG_COOKIE, translate, type Lang, type MessageKey, type Vars } from "./i18n";

/**
 * What every page reads: the language (with t()) and the public part of config/cagar.json. Both come from the
 * server layout, so the first render already has the right language and values.
 */
interface AppState {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: MessageKey, vars?: Vars) => string;
  config: PublicConfig;
}

const AppContext = createContext<AppState | null>(null);
const YEAR_SECONDS = 365 * 24 * 3600;

export function AppProvider({ lang: initial, config, children }: { lang: Lang; config: PublicConfig; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
    document.documentElement.lang = next;
  }, []);
  const value = useMemo<AppState>(
    () => ({ lang, setLang, t: (key, vars) => translate(lang, key, vars), config }),
    [lang, setLang, config],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <AppProvider>");
  return ctx;
}
