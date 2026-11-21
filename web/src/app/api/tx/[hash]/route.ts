import { chainViewFromEnv, viewGet } from "@cagar/server";

/** Pending, success or reverted: the checkout timeline's "Confirmed" step (ADR 0012). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  return viewGet(chainViewFromEnv, (v) => v.tx(hash));
}
