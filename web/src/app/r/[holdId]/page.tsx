import { Receipt } from "@/components/receipt/Receipt";
import { BadHoldId } from "@/components/receipt/BadHoldId";

/** `/r/<holdId>`: the receipt of one hold. A malformed id gets a plain explanation instead of a request. */
export const dynamic = "force-dynamic";

export default async function ReceiptPage({ params }: { params: Promise<{ holdId: string }> }) {
  const { holdId } = await params;
  if (!/^0x[0-9a-fA-F]{64}$/.test(holdId)) return <BadHoldId />;
  return <Receipt holdId={holdId.toLowerCase() as `0x${string}`} />;
}
