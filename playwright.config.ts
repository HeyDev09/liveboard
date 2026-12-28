import { defineConfig, devices } from "@playwright/test";
import { e2eDatabaseUrl } from "./e2e/db-url.ts";

// End-to-end tests: the real server (with the built client) on port 4100 and a separate database.
const PORT = 4100;
const DATABASE_URL = e2eDatabaseUrl();

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: {
    command: "npx tsx e2e/reset-db.ts && npm run build && npm start",
    url: `http://localhost:${PORT}/api/health`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: { PORT: String(PORT), DATABASE_URL, E2E_DATABASE_URL: DATABASE_URL, JWT_SECRET: "e2e-secret-that-is-long-enough", REDIS_URL: "" },
  },
});
