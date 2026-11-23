/**
 * Response headers for every page and API answer (ADR 0033). The values live in config/cagar.json under
 * web.securityHeaders; scripts/lib/config.ts checks them. next.config.ts calls this at build time.
 */
export interface NextHeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

export function securityHeaderRules(headers: Record<string, string>): NextHeaderRule[] {
  return [{ source: "/:path*", headers: Object.entries(headers).map(([key, value]) => ({ key, value })) }];
}
