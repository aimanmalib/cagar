import { createElement, Fragment, type ReactNode } from "react";

/**
 * The model writes light Markdown (`**MandateRevoked**`). The transcript shows its words as text, never as HTML,
 * so only bold is read: a closed `**…**` pair becomes <strong>, and any `**` left without a partner is dropped
 * rather than shown as two asterisks.
 */
export function agentTextParts(text: string): { text: string; bold: boolean }[] {
  const parts: { text: string; bold: boolean }[] = [];
  const pair = /\*\*(?=\S)([\s\S]*?\S)\*\*/g;
  let at = 0;
  for (let m = pair.exec(text); m; m = pair.exec(text)) {
    if (m.index > at) parts.push({ text: text.slice(at, m.index), bold: false });
    parts.push({ text: m[1]!, bold: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), bold: false });
  return parts.map((p) => ({ ...p, text: p.text.replaceAll("**", "") })).filter((p) => p.text !== "");
}

/** One model message, with bold kept and stray Markdown markers removed. */
export function AgentText({ text }: { text: string }): ReactNode {
  return createElement(
    Fragment,
    null,
    ...agentTextParts(text).map((p, i) => (p.bold ? createElement("strong", { key: i }, p.text) : createElement(Fragment, { key: i }, p.text))),
  );
}
