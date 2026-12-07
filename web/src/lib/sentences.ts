/**
 * Splits a title into its sentences, keeping each sentence's closing punctuation. A title without a sentence break
 * stays one piece. Written without a regex lookbehind: Safari before 16.4 refuses to parse any script that contains
 * one, which takes the whole page chunk down with it.
 */
export function sentences(text: string): string[] {
  const parts = text.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [];
  const out = parts.map((part) => part.trim()).filter((part) => part !== "");
  return out.length > 0 ? out : [text];
}
