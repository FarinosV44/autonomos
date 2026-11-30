import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3217);
const chrome = process.env.CI ? {} : { channel: "chrome" as const };

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: true,
  workers: 2,
  timeout: 45_000,
  reporter: [["list"]],
  use: { baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${port}` },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...chrome } },
    { name: "mobile", use: { ...devices["Pixel 7"], ...chrome } },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : { command: `npx next start -p ${port}`, port, reuseExistingServer: true, timeout: 60_000 },
});
