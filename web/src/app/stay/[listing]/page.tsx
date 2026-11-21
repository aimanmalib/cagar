import { publicConfigFromEnv } from "@cagar/server";
import { notFound } from "next/navigation";
import { Checkout } from "@/components/stay/Checkout";

/** `/stay/<listing>`: guest checkout for one listed merchant; anything else is the translated not-found page. */
export const dynamic = "force-dynamic";

export default async function StayPage({ params }: { params: Promise<{ listing: string }> }) {
  const { listing } = await params;
  if (!publicConfigFromEnv().merchants.some((m) => m.id === listing)) notFound();
  return <Checkout listing={listing} />;
}
