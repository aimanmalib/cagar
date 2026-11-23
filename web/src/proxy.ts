import cagar from "@config/cagar.json";
import { NextResponse, type NextRequest } from "next/server";
import { newNonce, pagePolicy, rpcOrigins } from "./lib/csp";
import { networks, walletConnectProjectId } from "./lib/env";

const CSP = "Content-Security-Policy";

// The browser only calls this server and the RPC of the networks the build offers (ADR 0035).
const RPC = walletConnectProjectId ? null : rpcOrigins(networks.map((n) => n.chain));

/** Pages only: a fresh nonce script policy on the request (Next reads it) and on the answer (ADR 0034). */
export function proxy(request: NextRequest): NextResponse {
  const policy = pagePolicy(cagar.web, newNonce(), process.env.NODE_ENV === "development", RPC);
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
