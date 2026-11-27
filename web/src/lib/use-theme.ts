"use client";

import { useSyncExternalStore } from "react";
import { DARK_QUERY, THEME_CHANGED, currentTheme, type Theme } from "./theme";

function subscribe(onChange: () => void): () => void {
  const media = matchMedia(DARK_QUERY);
  media.addEventListener("change", onChange);
  window.addEventListener(THEME_CHANGED, onChange);
  return () => {
    media.removeEventListener("change", onChange);
    window.removeEventListener(THEME_CHANGED, onChange);
  };
}

/** The theme in force, kept current; the server render assumes light (only labels and the wallet dialog read it). */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, currentTheme, () => "light");
}
