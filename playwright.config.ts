import { defineConfig, devices } from "@playwright/test";

const port = process.env.KAUGIAN_E2E_PORT || "8791";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: ".cache/playwright-output",
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  use: { baseURL, trace: "retain-on-failure" },
  webServer: {
    command: "node scripts/start-e2e.cjs",
    url: baseURL + "/qa",
    timeout: 45_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-mobile", use: { ...devices["iPhone 13"], defaultBrowserType: "webkit" } },
  ],
});
