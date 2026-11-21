import { statusFromEnv, statusGet } from "@cagar/server";

/** RPC and indexer status for the banner (ADR 0011): GET /api/status → { rpc, head, indexedBlock, indexer }. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return statusGet(() => statusFromEnv());
}
