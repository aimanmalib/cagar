/**
 * Config for the one-command local demo (demo/run.sh, ADR 0019). The demo container serves one person on a private
 * chain, so `config/cagar.json` → `demoRun.overrides` lifts the per-visitor limits there. Each key is a dotted path
 * into the config; a path that does not exist is an error, so a renamed setting cannot be skipped without notice.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export function applyOverrides(config: Record<string, Json>, overrides: Record<string, Json>): Record<string, Json> {
  const out = structuredClone(config);
  for (const [path, value] of Object.entries(overrides)) {
    if (path.startsWith("$")) continue;
    const keys = path.split(".");
    const last = keys.pop() as string;
    let node: Json = out;
    for (const k of keys) {
      node = typeof node === "object" && node !== null && !Array.isArray(node) ? (node[k] ?? null) : null;
    }
    if (typeof node !== "object" || node === null || Array.isArray(node) || !(last in node)) {
      throw new Error(`demoRun.overrides: no setting at "${path}"`);
    }
    node[last] = value;
  }
  return out;
}

/** `node scripts/lib/demo-config.ts <config in> <config out>` (Node 22 strips the types). */
if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const [src, dest] = process.argv.slice(2);
  if (!src || !dest) throw new Error("usage: demo-config.ts <config in> <config out>");
  const config = JSON.parse(readFileSync(src, "utf8")) as Record<string, Json>;
  const demo = config.demoRun as { overrides?: Record<string, Json> } | undefined;
  writeFileSync(dest, JSON.stringify(applyOverrides(config, demo?.overrides ?? {}), null, 2));
}
