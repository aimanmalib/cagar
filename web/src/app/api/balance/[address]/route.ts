import { chainViewFromEnv, viewGet } from "@cagar/server";

/** tUSD8 balance of one address, for "Use my wallet" (ADR 0012). */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return viewGet(chainViewFromEnv, (v) => v.balance(address));
}
