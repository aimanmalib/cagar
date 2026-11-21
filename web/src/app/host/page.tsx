import { publicConfigFromEnv } from "@cagar/server";
import { HostBoard } from "@/components/host/HostBoard";

/** `/host?m=<merchant>`: the host board of one demo merchant; no or an unknown `m` opens the judge path's listing. */
export const dynamic = "force-dynamic";

export default async function HostPage({ searchParams }: { searchParams: Promise<{ m?: string | string[] }> }) {
  const { m } = await searchParams;
  const config = publicConfigFromEnv();
  const demo = config.merchants.filter((x) => x.demo);
  const wanted = typeof m === "string" ? m : undefined;
  const id = demo.find((x) => x.id === wanted)?.id ?? demo.find((x) => x.id === config.web.judgeListing)?.id ?? demo[0]!.id;
  return <HostBoard key={id} merchantId={id} />;
}
