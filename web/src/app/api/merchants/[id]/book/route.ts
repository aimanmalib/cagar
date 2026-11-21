import { bookPost, merchantApiFromEnv } from "@cagar/server";

/**
 * Merchant booking API, the x402-style hold handshake (PRD D10, ADR 0010): without X-Cagar-Hold → 402 and a signed
 * quote; with the hold id of a hold that covers it → 200 and the booking. Logic lives in @cagar/server.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return bookPost(req, (await params).id, merchantApiFromEnv);
}
