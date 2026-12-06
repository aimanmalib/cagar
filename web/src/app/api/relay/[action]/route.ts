import { relayerFromEnv, relayPost, relayStatus } from "@cagar/server";

/**
 * Cagar's gasless relayer over HTTP (ADR 0008). Checks and request handling live in @cagar/server; this file
 * only names the route: POST /api/relay/<action> with a JSON body, GET /api/relay/status for the app's banner.
 * Actions: authorize, demo-authorize, register-mandate, permit-and-register, agent-hold, release-expired, revoke-with-sig.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ action: string }> }) {
  if ((await params).action !== "status") return Response.json({ ok: false, error: "not_found" }, { status: 404 });
  return relayStatus(relayerFromEnv);
}

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  return relayPost(req, (await params).action, relayerFromEnv);
}
