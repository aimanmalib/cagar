import { mandateDeskFromEnv, mandateGet } from "@cagar/server";

/** One mandate read from chain: terms, open exposure, revoked (ADR 0016). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return mandateGet((await params).id, mandateDeskFromEnv);
}
