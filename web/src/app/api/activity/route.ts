import { NextResponse } from "next/server";
import { activityFromEnv } from "@cagar/server";

/**
 * Activity feed from the indexer (ADR 0009): GET /api/activity → { counts, events }. Counts are what the judge path
 * on `/` shows; events are the newest indexed contract events, newest first. Reads SQLite only, never the RPC.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "cache-control": "no-store" };

export function GET() {
  try {
    return NextResponse.json(activityFromEnv(), { headers: noStore });
  } catch (e) {
    console.error("[activity] not available:", e instanceof Error ? e.message : e);
    return NextResponse.json(
      { ok: false, error: "unavailable", message: "Activity is not available right now." },
      { status: 503, headers: noStore },
    );
  }
}
