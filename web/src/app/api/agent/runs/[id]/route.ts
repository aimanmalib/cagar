import { agentFromEnv, agentRunGet } from "@cagar/server";

/** One stored agent run with its transcript and transaction hashes (ADR 0015). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return agentRunGet((await params).id, agentFromEnv);
}
