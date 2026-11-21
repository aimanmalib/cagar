/**
 * Next calls register() once per server process. With CAGAR_WORKER=on the indexer and keeper run inside the
 * app's process (ADR 0009), so the keeper shares the relayer's nonce queue with the API routes instead of
 * racing it from a second process. Off by default: `next dev` and builds start no background loop.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.CAGAR_WORKER !== "on") return;
  const { workerFromEnv } = await import("@cagar/server");
  workerFromEnv().start();
  console.log("[indexer] worker started");
}
