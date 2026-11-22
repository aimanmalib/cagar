import type { MessageKey, Vars } from "./i18n";

/** The fields of GET /api/status the banner reads (server/src/web.ts `Status`). */
export interface BannerStatus {
  rpc: "up" | "down";
  head: number | null;
  indexedBlock: number | null;
  indexer: "ok" | "behind" | "off";
}

export interface Banner {
  key: MessageKey;
  vars: Vars;
  tone: "bad" | "warn";
}

/**
 * What the status banner says (ADR 0011, U2 in the build plan), or null when there is nothing to warn about.
 * Worst first: the app's own API unreachable, then the Aevum RPC down, then the indexer trailing the chain.
 * `failed` = the last poll of /api/status failed; its last good answer is stale then and is not shown.
 */
export function bannerFor(status: BannerStatus | null, failed: boolean, seconds: number): Banner | null {
  if (failed) return { key: "banner.serverDown", vars: { seconds }, tone: "bad" };
  if (!status) return null;
  if (status.rpc === "down") return { key: "banner.rpcDown", vars: { seconds }, tone: "bad" };
  if (status.indexer === "behind" && status.head !== null && status.indexedBlock !== null)
    return { key: "banner.indexerBehind", vars: { blocks: status.head - status.indexedBlock }, tone: "warn" };
  return null;
}
