import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyOverrides } from "./demo-config";

const config: unknown = JSON.parse(readFileSync(new URL("../../config/cagar.json", import.meta.url), "utf8"));

describe("demo config overrides", () => {
  it("sets nested values without touching the source", () => {
    const src = { relayer: { perIpPerMinute: 10, retry: { attempts: 4 } } };
    const out = applyOverrides(src, { "relayer.perIpPerMinute": 99, "relayer.retry.attempts": 1, $comment: "x" });
    expect(out).toEqual({ relayer: { perIpPerMinute: 99, retry: { attempts: 1 } } });
    expect(src.relayer.perIpPerMinute).toBe(10);
  });

  it("refuses a path that is not in the config", () => {
    expect(() => applyOverrides({ relayer: { a: 1 } }, { "relayer.b": 2 })).toThrow(/relayer\.b/);
    expect(() => applyOverrides({ relayer: { a: 1 } }, { "relay.a": 2 })).toThrow(/relay\.a/);
  });

  it("every override in config/cagar.json names an existing setting", () => {
    const c = config as unknown as Parameters<typeof applyOverrides>[0];
    const overrides = (c.demoRun as { overrides: Parameters<typeof applyOverrides>[1] }).overrides;
    expect(Object.keys(overrides).filter((k) => !k.startsWith("$")).length).toBeGreaterThan(0);
    expect(() => applyOverrides(c, overrides)).not.toThrow();
  });
});
