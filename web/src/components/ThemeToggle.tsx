"use client";

import { useApp } from "@/lib/app-context";
import { chooseTheme } from "@/lib/theme";
import { useTheme } from "@/lib/use-theme";

/**
 * Dark theme switch (ADR 0038): a toggle button, pressed = dark. The name stays "Dark theme" in both states so a screen
 * reader hears one control whose pressed state changes; the icon (picked by CSS) shows what a press gives.
 */
export function ThemeToggle() {
  const { t } = useApp();
  const theme = useTheme();
  return (
    <button
      type="button"
      className="theme"
      aria-pressed={theme === "dark"}
      aria-label={t("theme.dark")}
      title={t(theme === "dark" ? "theme.toLight" : "theme.toDark")}
      onClick={() => chooseTheme(theme === "dark" ? "light" : "dark")}
    >
      <svg className="moon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
      </svg>
      <svg className="sun" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
      </svg>
    </button>
  );
}
