import { NextResponse } from "next/server";
import { relayerFromEnv, type Relayer } from "@cagar/server";

/**
 * Cagar's gasless relayer over HTTP (ADR 0008). All checks live in @cagar/server; this file only adapts
 * the request: POST /api/relay/<action> with a JSON body, GET /api/relay/status for the app's banner.
 * Actions: authorize, demo-authorize, register-mandate, permit-and-register, agent-hold, release-expired.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16_384;
const noStore = { "cache-control": "no-store" };

function relayer(): Relayer | undefined {
  try {
    return relayerFromEnv();
  } catch (e) {
    console.error("[relay] not configured:", e instanceof Error ? e.message : e);
    return undefined;
  }
}

const unavailable = () =>
  NextResponse.json(
    { ok: false, error: "unavailable", message: "Gasless mode is not available right now." },
    { status: 503, headers: noStore },
  );

export async function GET(_req: Request, { params }: { params: Promise<{ action: string }> }) {
  if ((await params).action !== "status") return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  const r = relayer();
  return r ? NextResponse.json(r.info(), { headers: noStore }) : NextResponse.json({ enabled: false }, { headers: noStore });
}

export async function POST(req: Request, { params }: { params: Promise<{ action: string }> }) {
  const r = relayer();
  if (!r) return unavailable();
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: "bad_request", message: "Request body is too large." }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, error: "bad_request", message: "Invalid JSON." }, { status: 400 });
  }
  const res = await r.handle((await params).action, body, { headers: req.headers });
  return NextResponse.json(res.body, { status: res.status, headers: noStore });
}
