import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_ATTR, THEME_COOKIE, chooseTheme, currentTheme, isTheme } from "./theme";

// A minimal browser: <html data-*>, document.cookie, a system preference and window events.
let systemDark = false;
beforeEach(() => {
  systemDark = false;
  vi.stubGlobal("document", { documentElement: { dataset: {} as Record<string, string> }, cookie: "" });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("dark") && systemDark }));
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

describe("theme (ADR 0038)", () => {
  it("accepts only light and dark", () => {
    expect(isTheme("light") && isTheme("dark")).toBe(true);
    expect(isTheme("terang") || isTheme("") || isTheme(undefined)).toBe(false);
  });

  it("follows the system until the visitor chooses", () => {
    expect(currentTheme()).toBe("light");
    systemDark = true;
    expect(currentTheme()).toBe("dark");
    document.documentElement.dataset.tema = THEME_ATTR.light;
    expect(currentTheme()).toBe("light");
  });

  it("writes the choice on <html> in the token.css values, keeps it in a cookie and tells listeners", () => {
    chooseTheme("dark");
    expect(document.documentElement.dataset.tema).toBe("gelap");
    expect(document.cookie).toMatch(new RegExp(`^${THEME_COOKIE}=dark; path=/; max-age=\\d+; samesite=lax$`));
    expect(window.dispatchEvent).toHaveBeenCalledOnce();
    expect(currentTheme()).toBe("dark");
  });
});
