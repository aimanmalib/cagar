import en from "@locales/en.json";
import ms from "@locales/ms.json";

/**
 * UI text lives in locales/en.json and locales/ms.json (same keys); code only names keys (ADR 0011).
 * English is the default; the choice is kept in the `cagar-lang` cookie so the server renders the right language.
 */
export const LANGS = ["en", "ms"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "en";
export const LANG_COOKIE = "cagar-lang";

type Tree = { [k: string]: string | Tree };
type Paths<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Paths<T[K], `${P}${K}.`>;
}[keyof T & string];

export type MessageKey = Paths<typeof en>;
export type Vars = Record<string, string | number>;

export const messages: Record<Lang, Tree> = { en, ms };

export function isLang(v: string | null | undefined): v is Lang {
  return (LANGS as readonly string[]).includes(v ?? "");
}

function lookup(tree: Tree, key: string): string | undefined {
  let node: string | Tree | undefined = tree;
  for (const part of key.split(".")) node = typeof node === "object" ? node[part] : undefined;
  return typeof node === "string" ? node : undefined;
}

/** Text for `key` in `lang`, with `{name}` filled from `vars`. Falls back to English, then to the key itself. */
export function translate(lang: Lang, key: MessageKey, vars?: Vars): string {
  const text = lookup(messages[lang], key) ?? lookup(messages.en, key) ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;
}

/** Every leaf key of a message tree, dotted. */
export function leafKeys(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? [prefix + k] : leafKeys(v, `${prefix}${k}.`)));
}

/** The `{name}` placeholders used in one message. */
export function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

/** Problems that make two locale files disagree: missing keys, empty text, different placeholders. */
export function compareLocales(a: Tree, b: Tree, names: [string, string] = ["en", "ms"]): string[] {
  const ka = new Set(leafKeys(a));
  const kb = new Set(leafKeys(b));
  const problems: string[] = [];
  for (const k of ka) if (!kb.has(k)) problems.push(`${k} is missing in ${names[1]}`);
  for (const k of kb) if (!ka.has(k)) problems.push(`${k} is missing in ${names[0]}`);
  for (const k of ka) {
    if (!kb.has(k)) continue;
    const va = lookup(a, k)!;
    const vb = lookup(b, k)!;
    if (!va.trim() || !vb.trim()) problems.push(`${k} is empty`);
    if (placeholders(va).join() !== placeholders(vb).join()) problems.push(`${k} has different placeholders`);
  }
  return problems;
}
