import type { PublicConfig } from "@cagar/server";
import { txUrl } from "./api";

/**
 * The console's agent runs send nothing on a refusal: the guard or a contract simulation stops them. config web.agentRefusalTx
 * is the same refusal mined on purpose (status 0), so a block with that revert can point at it. Only on the network the
 * transaction lives on, and only when an explorer is known; null = no "Seen on chain" line.
 */
export function refusalOnChain(config: Pick<PublicConfig, "web" | "network">, block: { by: string; name: string } | undefined): string | null {
  const { agentRefusalTx: hash, agentRefusal: mined } = config.web;
  if (!hash || !block || block.by === "relayer" || block.name !== mined.error || config.network?.name !== mined.network) return null;
  return txUrl(config.network.explorer, hash);
}
