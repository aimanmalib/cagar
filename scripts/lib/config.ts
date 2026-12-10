import { readFileSync, existsSync } from "node:fs";
import { getAddress, isAddress, parseUnits, type Address } from "viem";

/** Shape of config/cagar.json (ADR 0006). Amounts are tUSD8 decimal strings. */
export interface MerchantKeys {
  merchant: Address;
  payout: Address;
  captureSigner: Address;
  quoteSigner: Address;
}

export interface MerchantConfig {
  id: string;
  displayName: string;
  demo: boolean;
  inDemoMandate: boolean;
  /** Prefix of the .env variables holding this merchant's keys on a non-local network. */
  env: string;
  aevum: MerchantKeys;
  local: MerchantKeys;
}

export interface NetworkConfig {
  chainId: number;
  rpc: string;
  explorer: string | null;
  tusd8: Address | null;
  local: boolean;
  addressSet: "aevum" | "local";
  contracts: Deployment | null;
}

export interface AccountConfig {
  env: string;
  aevum: Address;
  local: Address;
}

export interface CaptureItem {
  id: string;
  amount: string;
  label: { en: string; ms: string };
}

export interface CagarConfig {
  token: { symbol: string; decimals: number };
  networks: Record<string, NetworkConfig>;
  accounts: Record<"relayer" | "demoGuest" | "demoOwner" | "agent", AccountConfig>;
  merchants: MerchantConfig[];
  guestHold: { amount: string; holdSeconds: number; realWorldHoldSeconds: number; signatureSeconds: number };
  captureItems: CaptureItem[];
  demoMandate: { maxPerHold: string; maxOpenExposure: string; maxHoldSeconds: number; validDays: number };
  cycleA: { merchant: string; captures: string[][]; localGuestTopUp: string };
  agentCycles: { task: string; merchant: string; captures: string[]; outsideMerchant: string; revertGas: number };
  recycle: { guestBelow: string; guestTarget: string; signatureSeconds: number };
  relayer: RelayerConfig;
  indexer: IndexerConfig;
  keeper: KeeperConfig;
  merchantApi: MerchantApiConfig;
  host: HostConfig;
  web: WebConfig;
  agent: AgentConfig;
}

/** One search_stays result (ADR 0015). merchantId null = not a registered merchant (the drill decoy, paying `payTo`). */
export interface AgentListing {
  id: string;
  merchantId: string | null;
  payTo?: Address;
  area: string;
  /** Untrusted listing text: the model sees it only between markers. */
  text: string;
}

/** Booking agent (PRD D9, ADR 0015). */
export interface AgentConfig {
  model: string;
  effort: "low" | "medium" | "high";
  maxTokens: number;
  maxTurns: number;
  llmTimeoutMs: number;
  runsPerDay: number;
  runsPerIpPerDay: number;
  /** Console Create (E2, ADR 0016): demo mandates one visitor IP may register per day. */
  mandatesPerIpPerDay: number;
  concurrentRuns: number;
  maxTaskChars: number;
  requestSeconds: number;
  /** File name beside cagar.json. */
  systemPromptFile: string;
  listings: AgentListing[];
}

/** Host board /host (ADR 0013): capture/release requests per visitor per minute. */
export interface HostConfig {
  perIpPerMinute: number;
}

/** Web app settings (ADR 0011). Integers except judgeListing (a merchant id) and repoUrl. */
export interface WebConfig {
  judgeListing: string;
  repoUrl: string;
  /** Where the home page's "Under the hood" SDK link points (ADR 0032). */ sdkUrl: string;
  /** Where the home page hero's slides link points (an https URL, ADR 0048). */ deckUrl: string;
  /** The demo video on the home page's Demo section (an https URL); empty = the section shows no video. */ videoUrl: string; /** Product capture shown until play (ADR 0056). */ videoPoster: string;
  /** Link-preview crawlers robots.txt lets fetch every page in a group of their own (ADR 0040). */ previewBots: string[];
  statusPollSeconds: number;
  rpcTimeoutMs: number;
  indexerLagBlocks: number;
  activityPollSeconds: number;
  /** Checkout: how often the page asks whether the hold's transaction is mined (ADR 0012). */
  txPollSeconds: number;
  /** Receipt /r/<holdId>: how often the page reads the hold state and its history again. */
  receiptPollSeconds: number;
  /** Host board /host: how often it reads the merchant's open holds (ADR 0013). */
  hostPollSeconds: number;
  /** Response headers on every answer of the web app (ADR 0033). */
  securityHeaders: Record<string, string>;
  /** script-src directive for pages; {nonce} becomes a fresh nonce per request (ADR 0034). */
  scriptPolicy: string;
  /** Appended to scriptPolicy under `next dev` only. */
  scriptPolicyDevExtra: string;
  /** connect-src directive for pages; {rpc} becomes the offered networks' RPC origins (ADR 0035). */ connectPolicy: string; /** A refusal mined on purpose that the agent console links as Seen on chain; "" = no link. */ agentRefusalTx: string; agentRefusal: { network: string; error: string };
  /** Home "Source verified" badge (ADR 0053): seconds one explorer answer is reused; ms before a read counts as not verified. */ sourceCheckSeconds: number; sourceCheckTimeoutMs: number;
}

/** Indexer polling (ADR 0009). All values are integers. */
export interface IndexerConfig {
  pollSeconds: number;
  chunkBlocks: number;
  confirmations: number;
  rescanBlocks: number;
  activityLimit: number;
}

/** Merchant 402 booking API (ADR 0010). Integers. */
export interface MerchantApiConfig {
  quoteSeconds: number;
  minRemainingSeconds: number;
  perIpPerMinute: number;
}

/** Keeper that releases expired holds (ADR 0009). */
export interface KeeperConfig {
  intervalSeconds: number;
  alertAfterFailures: number;
}

/** Gasless relayer limits (ADR 0008). Seconds and counts are integers; amounts are tUSD8 decimal strings. */
export interface RelayerConfig {
  perIpPerMinute: number;
  perPayerPerMinute: number;
  demoGuestPerIpPerDay: number;
  dailyTxLimit: number;
  maxGuestHoldAmount: string;
  maxSignatureSeconds: number;
  maxHoldSeconds: number;
  inFlightSeconds: number;
  replaySeconds: number;
  retry: { attempts: number; baseMs: number; maxMs: number };
  trustedProxyHops: number;
  cloudflareRanges: string[];
}

/** Addresses written by `make deploy-*` (state/deployments/<chainId>.json) or pinned in the config. */
export interface Deployment {
  chainId: number;
  startBlock: number;
  tusd8: Address;
  merchantRegistry: Address;
  holdVault: Address;
  mandateBook: Address;
}

export const CONFIG_URL = new URL("../../config/cagar.json", import.meta.url);
/**
 * Where `make deploy-*` writes deployment files (state/deployments/, beside config/). Resolved from CONFIG_URL, not
 * from `import.meta.url`: bundlers (Turbopack) treat `new URL("literal", import.meta.url)` as an asset to copy and
 * fail on this folder, which is not in git. Bundled code passes explicit paths (CAGAR_CONFIG, CAGAR_DEPLOYMENT;
 * ADR 0008); the ignore comments below keep these runtime reads out of the bundle's file tracing.
 */
function deploymentsDir(): URL {
  return new URL("../state/deployments/", CONFIG_URL);
}

export function loadConfig(url: URL = CONFIG_URL): CagarConfig {
  const config = JSON.parse(readFileSync(/* turbopackIgnore: true */ url, "utf8")) as CagarConfig;
  const problems = validateConfig(config);
  if (problems.length > 0) throw new Error(`config/cagar.json is invalid:\n- ${problems.join("\n- ")}`);
  return config;
}

/** Every rule the scripts rely on. Returns human-readable problems (empty = valid). */
export function validateConfig(c: CagarConfig): string[] {
  const problems: string[] = [];
  const amount = (label: string, v: unknown) => {
    if (typeof v !== "string" || !/^\d+(\.\d+)?$/.test(v)) problems.push(`${label} must be a decimal string`);
    else if (parseUnits(v, c.token.decimals) <= 0n) problems.push(`${label} must be above 0`);
  };
  const address = (label: string, v: unknown) => {
    if (typeof v !== "string" || !isAddress(v, { strict: false }) || getAddress(v) !== v) {
      problems.push(`${label} must be a checksummed address`);
    }
  };
  for (const [name, n] of Object.entries(c.networks)) {
    if (!Number.isInteger(n.chainId)) problems.push(`networks.${name}.chainId must be an integer`);
    if (n.addressSet !== "aevum" && n.addressSet !== "local") problems.push(`networks.${name}.addressSet unknown`);
    if (n.tusd8 !== null) address(`networks.${name}.tusd8`, n.tusd8);
  }
  for (const [role, a] of Object.entries(c.accounts)) {
    address(`accounts.${role}.aevum`, a.aevum);
    address(`accounts.${role}.local`, a.local);
  }
  const ids = new Set<string>();
  c.merchants.forEach((m, i) => {
    if (ids.has(m.id)) problems.push(`merchants[${i}].id "${m.id}" is used twice`);
    ids.add(m.id);
    if (!m.displayName) problems.push(`merchants[${i}].displayName is empty`);
    for (const set of ["aevum", "local"] as const) {
      for (const field of ["merchant", "payout", "captureSigner", "quoteSigner"] as const) {
        address(`merchants[${i}].${set}.${field}`, m[set]?.[field]);
      }
    }
  });
  amount("guestHold.amount", c.guestHold.amount);
  const items = new Set<string>();
  c.captureItems.forEach((it, i) => {
    items.add(it.id);
    amount(`captureItems[${i}].amount`, it.amount);
    if (!it.label?.en || !it.label?.ms) problems.push(`captureItems[${i}] needs both an en and an ms label`);
  });
  amount("demoMandate.maxPerHold", c.demoMandate.maxPerHold);
  amount("demoMandate.maxOpenExposure", c.demoMandate.maxOpenExposure);
  if (!ids.has(c.cycleA.merchant)) problems.push(`cycleA.merchant "${c.cycleA.merchant}" is not a merchant id`);
  for (const id of c.cycleA.captures.flat()) {
    if (!items.has(id)) problems.push(`cycleA.captures uses unknown item "${id}"`);
  }
  amount("cycleA.localGuestTopUp", c.cycleA.localGuestTopUp);
  const ac = c.agentCycles;
  if (!c.merchants.some((m) => m.id === ac?.merchant && m.inDemoMandate)) problems.push(`agentCycles.merchant "${ac?.merchant}" must be a merchant in the demo mandate`);
  if (!c.merchants.some((m) => m.id === ac?.outsideMerchant && !m.inDemoMandate)) problems.push(`agentCycles.outsideMerchant "${ac?.outsideMerchant}" must be a merchant outside the demo mandate`);
  if (!Array.isArray(ac?.captures) || ac.captures.length === 0 || ac.captures.some((id) => !items.has(id))) problems.push("agentCycles.captures must list capture item ids");
  const maxTask = c.agent?.maxTaskChars ?? 0;
  if (!ac?.task?.trim() || ac.task.length > maxTask) problems.push(`agentCycles.task must be 1..${maxTask} characters`);
  if (!(Number.isInteger(ac?.revertGas) && ac.revertGas >= 21000)) problems.push("agentCycles.revertGas must be an integer of at least 21000");
  amount("recycle.guestBelow", c.recycle?.guestBelow);
  amount("recycle.guestTarget", c.recycle?.guestTarget);
  if (problems.every((p) => !p.startsWith("recycle."))) {
    const d = c.token.decimals;
    if (parseUnits(c.recycle.guestTarget, d) < parseUnits(c.recycle.guestBelow, d)) {
      problems.push("recycle.guestTarget must not be below recycle.guestBelow");
    }
  }
  if (!Number.isInteger(c.recycle?.signatureSeconds) || c.recycle.signatureSeconds <= 0) {
    problems.push("recycle.signatureSeconds must be a positive integer");
  }
  problems.push(...validateRelayer(c), ...validateWorker(c), ...validateAgent(c));
  return problems;
}

function validateRelayer(c: CagarConfig): string[] {
  const r = c.relayer;
  if (!r) return ["relayer block is missing"];
  const problems: string[] = [];
  const counts = [
    "perIpPerMinute", "perPayerPerMinute", "demoGuestPerIpPerDay", "dailyTxLimit",
    "maxSignatureSeconds", "maxHoldSeconds", "inFlightSeconds", "replaySeconds",
  ] as const;
  for (const k of counts) if (!Number.isInteger(r[k]) || r[k] <= 0) problems.push(`relayer.${k} must be a positive integer`);
  if (!Number.isInteger(r.trustedProxyHops) || r.trustedProxyHops < 0) problems.push("relayer.trustedProxyHops must be 0 or more");
  for (const k of ["attempts", "baseMs", "maxMs"] as const) {
    if (!Number.isInteger(r.retry?.[k]) || r.retry[k] <= 0) problems.push(`relayer.retry.${k} must be a positive integer`);
  }
  if (!/^\d+(\.\d+)?$/.test(r.maxGuestHoldAmount ?? "")) problems.push("relayer.maxGuestHoldAmount must be a decimal string");
  if (!Array.isArray(r.cloudflareRanges) || r.cloudflareRanges.length === 0) problems.push("relayer.cloudflareRanges is empty");
  for (const range of r.cloudflareRanges ?? []) {
    if (!/^[0-9a-fA-F:.]+\/\d{1,3}$/.test(range)) problems.push(`relayer.cloudflareRanges "${range}" is not a CIDR`);
  }
  if (r.maxHoldSeconds < c.guestHold.holdSeconds) problems.push("relayer.maxHoldSeconds is below guestHold.holdSeconds");
  return problems;
}

function validateWorker(c: CagarConfig): string[] {
  const { indexer: i, keeper: k } = c;
  if (!i || !k) return ["indexer and keeper blocks are required"];
  const problems: string[] = [];
  const positive = (label: string, v: number) => {
    if (!Number.isInteger(v) || v <= 0) problems.push(`${label} must be a positive integer`);
  };
  for (const key of ["pollSeconds", "chunkBlocks", "rescanBlocks", "activityLimit"] as const) positive(`indexer.${key}`, i[key]);
  for (const key of ["intervalSeconds", "alertAfterFailures"] as const) positive(`keeper.${key}`, k[key]);
  if (!Number.isInteger(i.confirmations) || i.confirmations < 0) problems.push("indexer.confirmations must be 0 or more");
  // Each chunk re-reads the rescan window, so a chunk no larger than it would never move forward.
  if (i.chunkBlocks <= i.rescanBlocks) problems.push("indexer.chunkBlocks must be larger than indexer.rescanBlocks");
  const m = c.merchantApi;
  if (!m) return [...problems, "merchantApi block is missing"];
  for (const key of ["quoteSeconds", "minRemainingSeconds", "perIpPerMinute"] as const) positive(`merchantApi.${key}`, m[key]);
  // A booking needs minRemainingSeconds left on the hold, so a fresh quoted hold must last longer than that.
  if (m.minRemainingSeconds >= c.guestHold.holdSeconds) problems.push("merchantApi.minRemainingSeconds must be below guestHold.holdSeconds");
  if (!c.host) return [...problems, "host block is missing"];
  positive("host.perIpPerMinute", c.host.perIpPerMinute);
  const w = c.web; if (!w) return [...problems, "web block is missing"];
  if (!Array.isArray(w.previewBots) || !w.previewBots.length || w.previewBots.some((b) => typeof b !== "string" || !/^[A-Za-z][\w.-]*$/.test(b))) problems.push("web.previewBots must be a list of crawler names");
  for (const key of ["statusPollSeconds", "rpcTimeoutMs", "indexerLagBlocks", "activityPollSeconds", "txPollSeconds", "receiptPollSeconds", "hostPollSeconds", "sourceCheckSeconds", "sourceCheckTimeoutMs"] as const) positive(`web.${key}`, w[key]);
  for (const key of ["repoUrl", "sdkUrl", "deckUrl", "videoUrl"] as const) {
    if (!(key === "videoUrl" && w[key] === "") && (typeof w[key] !== "string" || !/^https:\/\/\S+$/.test(w[key]))) problems.push(`web.${key} must be an https URL${key === "videoUrl" ? " or empty" : ""}`);
  } if (typeof w.videoPoster !== "string" || !/^(\/[\w.-]+\.(webp|jpg|png))?$/.test(w.videoPoster)) problems.push("web.videoPoster must be a site path to an image or empty"); if (typeof w.agentRefusalTx !== "string" || !/^(0x[0-9a-f]{64})?$/.test(w.agentRefusalTx) || !w.agentRefusal || !(w.agentRefusal.network in c.networks) || !/^[A-Z]\w*$/.test(w.agentRefusal.error ?? "")) problems.push("web.agentRefusalTx must be a transaction hash or empty, with agentRefusal naming a network and a revert");
  if (!c.merchants.some((x) => x.id === w.judgeListing)) problems.push("web.judgeListing must be a merchant id");
  problems.push(...securityHeaderProblems(w.securityHeaders), ...scriptPolicyProblems(w.scriptPolicy, w.scriptPolicyDevExtra), ...connectPolicyProblems(w.connectPolicy));
  return problems;
}

/** The headers must be plain strings, and the policy must say who may frame the pages (clickjacking, ADR 0033). */
export function securityHeaderProblems(h: unknown): string[] {
  if (!h || typeof h !== "object" || Array.isArray(h)) return ["web.securityHeaders must be an object of header names to values"];
  const problems: string[] = [];
  for (const [name, value] of Object.entries(h)) {
    if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(name)) problems.push(`web.securityHeaders: "${name}" is not a header name`);
    if (typeof value !== "string" || !value.trim() || /[\r\n]/.test(value)) problems.push(`web.securityHeaders.${name} must be a one-line string`);
  }
  const csp = (h as Record<string, unknown>)["Content-Security-Policy"];
  if (typeof csp !== "string" || !/(^|;)\s*frame-ancestors\s/.test(csp)) problems.push("web.securityHeaders.Content-Security-Policy must set frame-ancestors");
  return problems;
}

/** One script-src directive with a per-request nonce and no inline escape hatch (ADR 0034). */
export function scriptPolicyProblems(policy: unknown, devExtra: unknown): string[] {
  const oneLine = (v: unknown) => typeof v === "string" && v.trim() !== "" && !/[\r\n;]/.test(v);
  const problems: string[] = [];
  if (!oneLine(policy) || !/^script-src\s/.test(policy as string)) problems.push("web.scriptPolicy must be one script-src directive");
  else if (!(policy as string).includes("'nonce-{nonce}'")) problems.push("web.scriptPolicy must contain 'nonce-{nonce}'");
  if (typeof policy === "string" && /'unsafe-(inline|eval)'/.test(policy)) problems.push("web.scriptPolicy must not allow unsafe-inline or unsafe-eval");
  if (!oneLine(devExtra)) problems.push("web.scriptPolicyDevExtra must be a one-line string without ;");
  return problems;
}

/** One connect-src directive: the page's own origin plus the RPC origins, never any host (ADR 0035). */
export function connectPolicyProblems(policy: unknown): string[] {
  if (typeof policy !== "string" || /[\r\n;]/.test(policy) || !/^connect-src\s/.test(policy)) return ["web.connectPolicy must be one connect-src directive"];
  const problems: string[] = [];
  if (!/\s'self'(\s|$)/.test(policy) || !/\s\{rpc\}(\s|$)/.test(policy)) problems.push("web.connectPolicy must contain 'self' and {rpc}");
  if (/(^|\s)(\*|https?:|wss?:|data:|blob:)(\s|$)/.test(policy)) problems.push("web.connectPolicy must not allow any host or a whole scheme");
  return problems;
}

function validateAgent(c: CagarConfig): string[] {
  const a = c.agent;
  if (!a) return ["agent block is missing"];
  const problems: string[] = [];
  const counts = ["maxTokens", "maxTurns", "llmTimeoutMs", "runsPerDay", "runsPerIpPerDay", "mandatesPerIpPerDay", "concurrentRuns", "maxTaskChars", "requestSeconds"] as const;
  for (const k of counts) if (!Number.isInteger(a[k]) || a[k] <= 0) problems.push(`agent.${k} must be a positive integer`);
  if (typeof a.model !== "string" || !a.model) problems.push("agent.model is empty");
  if (!["low", "medium", "high"].includes(a.effort)) problems.push("agent.effort must be low, medium or high");
  if (typeof a.systemPromptFile !== "string" || !/^[\w.-]+$/.test(a.systemPromptFile)) problems.push("agent.systemPromptFile must be a file name");
  const merchants = new Set(c.merchants.map((m) => m.id));
  const ids = new Set<string>();
  (a.listings ?? []).forEach((l, i) => {
    if (ids.has(l.id)) problems.push(`agent.listings[${i}].id "${l.id}" is used twice`);
    ids.add(l.id);
    if (!l.text || !l.area) problems.push(`agent.listings[${i}] needs area and text`);
    if (l.merchantId === null) {
      if (typeof l.payTo !== "string" || !isAddress(l.payTo, { strict: false })) problems.push(`agent.listings[${i}].payTo must be an address`);
    } else if (!merchants.has(l.merchantId)) problems.push(`agent.listings[${i}].merchantId "${l.merchantId}" is not a merchant id`);
  });
  if (ids.size === 0) problems.push("agent.listings is empty");
  return problems;
}

export function networkByName(c: CagarConfig, name: string): NetworkConfig {
  const n = c.networks[name];
  if (!n) throw new Error(`Unknown network "${name}". Known: ${Object.keys(c.networks).join(", ")}`);
  return n;
}

/** Pinned addresses from the config win; otherwise the file the last `make deploy-*` wrote. */
export function deploymentFor(n: NetworkConfig, dir?: URL): Deployment {
  if (n.contracts) return n.contracts;
  // The folder is worked out only here: in the bundled app the URL it is built from may not resolve, and pinned
  // addresses must not depend on it (a default parameter would compute it first and throw).
  const file = new URL(`${n.chainId}.json`, dir ?? deploymentsDir());
  if (!existsSync(/* turbopackIgnore: true */ file)) {
    throw new Error(`No Cagar deployment for chain ${n.chainId}. Run the matching make deploy-* first.`);
  }
  return readDeployment(file);
}

export const readDeployment = (file: URL | string): Deployment =>
  JSON.parse(readFileSync(/* turbopackIgnore: true */ file, "utf8")) as Deployment;

export function merchantById(c: CagarConfig, id: string): MerchantConfig {
  const m = c.merchants.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown merchant "${id}"`);
  return m;
}

export function captureItemById(c: CagarConfig, id: string): CaptureItem {
  const it = c.captureItems.find((x) => x.id === id);
  if (!it) throw new Error(`Unknown capture item "${id}"`);
  return it;
}
