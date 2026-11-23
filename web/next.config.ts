import type { NextConfig } from "next";
import cagar from "../config/cagar.json";
import { securityHeaderRules } from "./src/lib/security-headers";

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@aevum-kit/aevum", "@cagar/sdk", "@cagar/server"],
  // No framework banner; the security headers come from config (ADR 0033).
  poweredByHeader: false,
  headers: async () => securityHeaderRules(cagar.web.securityHeaders),
};

export default config;
