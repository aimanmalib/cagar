import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@aevum-kit/aevum", "@cagar/server"],
};

export default config;
