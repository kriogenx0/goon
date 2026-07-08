import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "browser.spec.ts",
  timeout: 60_000,
  expect: { timeout: 10_000 },

  // Start both dev servers before the tests run
  webServer: [
    {
      command: "npm run dev:server",
      port: 2567,
      timeout: 30_000,
      reuseExistingServer: true,
    },
    {
      command: "npm run dev:client",
      port: 3000,
      timeout: 30_000,
      reuseExistingServer: true,
    },
  ],

  use: {
    baseURL: "http://localhost:3000",
    // Use system Chrome — avoids downloading a separate Chromium binary
    channel: "chrome",
    headless: false,          // show the browser window so results are visible
    viewport: { width: 1280, height: 720 },
    // Screenshots saved to tests/results/ for manual approve/deny review
    screenshot: "on",
    video: "on",
    trace: "retain-on-failure",
  },

  outputDir: "tests/results",

  projects: [
    {
      name: "chrome",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        // WebGL requires hardware acceleration — disable GPU sandbox for CI
        launchOptions: {
          args: ["--disable-gpu-sandbox", "--enable-unsafe-webgpu"],
        },
      },
    },
  ],
});
