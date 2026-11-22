import { defineConfig, devices } from "@playwright/test";

// Browser suite (ADR 0014). scripts/e2e.sh starts a local chain, deploys Cagar, starts the app and runs this suite
// against it; E2E_BASE_URL points at that app. Every flow runs on Chromium 1440 and WebKit iPhone 13; the screen
// and status-banner checks also run on Chromium at 320 px. One worker: the tests share one chain and one relayer.
export default defineConfig({
  testDir: "e2e",
  timeout: 180_000,
  // The indexer waits for confirmations and the host can be loaded: give pages time before failing.
  expect: { timeout: 45_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["dot"], ["json", { outputFile: process.env.E2E_JSON ?? "test-results/e2e.json" }]],
  use: { baseURL: process.env.E2E_BASE_URL, trace: "off", screenshot: "only-on-failure" },
  projects: [
    { name: "chromium-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "webkit-iphone13", use: { ...devices["iPhone 13"] } },
    {
      name: "chromium-320",
      testMatch: /(pages|outage)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 320, height: 720 } },
    },
  ],
});
