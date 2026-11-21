import { execFile } from "node:child_process";

/**
 * Alert sink for the keeper (ADR 0009). CAGAR_NOTIFY_CMD names an executable that is run without a shell as
 * `<cmd> "<message>" warn`; unset = the alert is only written to the log. The command is deployment-specific and
 * lives in the server's .env, never in the repository.
 */
export function commandAlert(command: string | undefined, timeoutMs = 30_000): (message: string) => Promise<void> {
  const cmd = command?.trim();
  if (!cmd) return async (message) => console.warn(`[keeper] ALERT ${message}`);
  return (message) =>
    new Promise((resolve, reject) => {
      execFile(cmd, [message, "warn"], { timeout: timeoutMs }, (error) => (error ? reject(error) : resolve()));
    });
}
