import cagar from "@config/cagar.json";
import { NextResponse, type NextRequest } from "next/server";
import { newNonce, pagePolicy } from "./lib/csp";

const CSP = "Content-Security-Policy";

/** Pages only: a fresh nonce script policy on the request (Next reads it) and on the answer (ADR 0034). */
export function proxy(request: NextRequest): NextResponse {
  const policy = pagePolicy(cagar.web, newNonce(), process.env.NODE_ENV === "development");
  const headers = new Headers(request.headers);
  headers.set(CSP, policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(CSP, policy);
  return response;
}

export const config = {
  // API answers, build assets and the icon files keep the base policy from next.config; router prefetches carry no HTML.
  matcher: [
    {
      source: "/((?!api/|_next/static|_next/image|favicon.ico|icon.png|opengraph-image).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
