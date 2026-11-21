import { holdGet, storeFromEnv } from "@cagar/server";

/** Every indexed event of one hold, oldest first (ADR 0010): what the receipt page `/r/<holdId>` reads. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ holdId: string }> }) {
  return holdGet((await params).holdId, storeFromEnv);
}
