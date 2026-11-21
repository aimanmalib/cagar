import { mandateDeskFromEnv, mandatePost } from "@cagar/server";

/** POST /api/agent/mandate/<id>/revoke: the demo owner revokes its mandate (ADR 0016). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await params;
  return mandatePost(req, id, action, mandateDeskFromEnv);
}
