import { defineConfig, devices } from "@playwright/test";

// Starts the gateway (PGlite locally, PostgreSQL in CI) and the built console.
// One worker: all tests share one gateway and its audit log.
export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "npx tsx src/main.ts",
      cwd: "../gateway",
      url: "http://localhost:8080/health",
      timeout: 180_000,
      reuseExistingServer: !process.env.CI,
      env: {
        PORT: "8080",
        PUBLIC_URL: "http://localhost:8080",
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? "memory://",
        CONSOLE_ORIGINS: "http://localhost:3000",
        AUDIT_STDOUT: "false",
      },
    },
    {
      command: "npx next start -p 3000",
      url: "http://localhost:3000",
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
