import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for TypeScript code across the workspace. They never touch a network or an LLM.
export default defineConfig({
  // The same path aliases as web/tsconfig.json, for the web helpers under test.
  resolve: {
    alias: {
      "@locales": fileURLToPath(new URL("./locales", import.meta.url)),
      "@config": fileURLToPath(new URL("./config", import.meta.url)),
    },
  },
  test: {
    include: ["scripts/**/*.test.ts", "packages/**/*.test.ts", "server/**/*.test.ts", "web/src/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
  },
});
