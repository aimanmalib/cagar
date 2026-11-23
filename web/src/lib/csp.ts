/**
 * Per-request script policy for pages (ADR 0034). The base policy (web.securityHeaders, ADR 0033) is sent on every
 * answer from next.config; pages get the same policy plus web.scriptPolicy with a fresh nonce, which Next reads back
 * from the request header and puts on its own inline scripts.
 */
export interface ScriptPolicyConfig {
  securityHeaders: Record<string, string>;
  scriptPolicy: string;
  scriptPolicyDevExtra: string;
}

/** 128 random bits, base64: the nonce must not be guessable by a page that injects markup. */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export function pagePolicy(web: ScriptPolicyConfig, nonce: string, dev: boolean): string {
  const base = web.securityHeaders["Content-Security-Policy"].replace(/;\s*$/, "");
  const script = web.scriptPolicy.replace("{nonce}", nonce) + (dev ? ` ${web.scriptPolicyDevExtra}` : "");
  return `${base}; ${script}`;
}
