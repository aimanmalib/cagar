import { mandateDeskFromEnv, mandatePost } from "@cagar/server";

/** Create a demo mandate for the console (ADR 0016). Logic lives in @cagar/server. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mandatePost(req, undefined, undefined, mandateDeskFromEnv);
}
