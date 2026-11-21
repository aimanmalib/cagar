import { chainViewFromEnv, viewGet } from "@cagar/server";

/** One hold as the vault holds it now: status, amounts, expiry (ADR 0012). The receipt page reads it with the history. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ holdId: string }> }) {
  const { holdId } = await params;
  return viewGet(chainViewFromEnv, (v) => v.hold(holdId));
}
