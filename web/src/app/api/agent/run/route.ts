import { agentFromEnv, agentRunPost } from "@cagar/server";

/** Booking agent run (PRD D9, ADR 0015). Logic lives in @cagar/server. A run can take a minute: the model plus one mined hold. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  return agentRunPost(req, agentFromEnv);
}
