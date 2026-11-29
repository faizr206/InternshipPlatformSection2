import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end journeys against the real backend serving the built frontend (npm run build first).
 * A throwaway SQLite file is used, and each test resets the demo scenario it needs.
 */
const PORT = 8765;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `rm -f ../backend/e2e.db && uv run --directory ../backend uvicorn app.main:app --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    env: { APP_DB: "e2e.db", DATA_SOURCE: "p01p03", OPENROUTER_API_KEY: "", LIVE_JOBS: "off" },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
