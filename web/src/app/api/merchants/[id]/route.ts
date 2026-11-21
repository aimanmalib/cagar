import { chainViewFromEnv, viewGet } from "@cagar/server";

/** The payee check for /stay/<listing> (ADR 0012): the listing next to what MerchantRegistry says on chain. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return viewGet(chainViewFromEnv, (v) => v.merchant(id));
}
