import { hostDeskFromEnv, hostHolds, hostPost } from "@cagar/server";

/**
 * Host board (ADR 0013): GET /api/host/<merchantId>/holds lists open holds from the indexer;
 * POST /api/host/<merchantId>/capture { holdId, items } and /release { holdId } sign with the demo merchant's capture key.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; action: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id, action } = await params;
  if (action !== "holds") return Response.json({ ok: false, error: "not_found" }, { status: 404 });
  return hostHolds(id, hostDeskFromEnv);
}

export async function POST(req: Request, { params }: Ctx) {
  const { id, action } = await params;
  return hostPost(req, id, action, hostDeskFromEnv);
}
