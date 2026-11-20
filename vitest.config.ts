import { defineConfig } from "vitest/config";

// Unit tests for TypeScript code across the workspace. They never touch a network or an LLM.
export default defineConfig({
  test: {
    include: ["scripts/**/*.test.ts", "packages/**/*.test.ts", "server/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
  },
});
