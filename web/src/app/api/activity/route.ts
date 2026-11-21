import { activityFromEnv, activityGet } from "@cagar/server";

/**
 * Activity feed from the indexer (ADR 0009): GET /api/activity → { counts, events }. Counts are what the judge path
 * on `/` shows; events are the newest indexed contract events, newest first. Reads SQLite only, never the RPC.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return activityGet(activityFromEnv);
}
