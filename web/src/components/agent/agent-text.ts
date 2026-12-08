import { createElement, Fragment, type ReactNode } from "react";

export type AgentTextPart = { text: string; bold: boolean; code: boolean };

/** Bold pairs in plain text: a closed `**…**` pair is bold, a `**` left without a partner is dropped. */
function boldParts(text: string): AgentTextPart[] {
  const parts: AgentTextPart[] = [];
  const pair = /\*\*(?=\S)([\s\S]*?\S)\*\*/g;
  let at = 0;
  for (let m = pair.exec(text); m; m = pair.exec(text)) {
    if (m.index > at) parts.push({ text: text.slice(at, m.index), bold: false, code: false });
    parts.push({ text: m[1]!, bold: true, code: false });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), bold: false, code: false });
  return parts.map((p) => ({ ...p, text: p.text.replaceAll("**", "") }));
}

/**
 * The model writes light Markdown (`**MandateRevoked**`, `` `MandateRevoked` ``). The transcript shows its words as
 * text, never as HTML, so only two marks are read: a closed `` `…` `` span becomes <code> (its words kept as written)
 * and a closed `**…**` pair becomes <strong>. A mark left without a partner is dropped rather than shown.
 */
export function agentTextParts(text: string): AgentTextPart[] {
  const parts: AgentTextPart[] = [];
  const span = /`([^`\n]+)`/g;
  let at = 0;
  const plain = (s: string) => parts.push(...boldParts(s).map((p) => ({ ...p, text: p.text.replaceAll("`", "") })));
  for (let m = span.exec(text); m; m = span.exec(text)) {
    if (m.index > at) plain(text.slice(at, m.index));
    parts.push({ text: m[1]!, bold: false, code: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) plain(text.slice(at));
  return parts.filter((p) => p.text !== "");
}

/** One model message, with bold and code spans kept and stray Markdown markers removed. */
export function AgentText({ text }: { text: string }): ReactNode {
  return createElement(
    Fragment,
    null,
    ...agentTextParts(text).map((p, i) =>
      p.code ? createElement("code", { key: i }, p.text) : p.bold ? createElement("strong", { key: i }, p.text) : createElement(Fragment, { key: i }, p.text),
    ),
  );
}
