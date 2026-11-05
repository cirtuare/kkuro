import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.E2E_DATA_DIR ??= mkdtempSync(join(tmpdir(), "kkuro-e2e-"));
export default defineConfig({
  testDir: "tests/browser",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1440, height: 1000 },
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
  },
  webServer: {
    command: "node tests/browser-server.mjs",
    url: "http://127.0.0.1:4173/api/health",
    reuseExistingServer: false,
    env: {
      PORT: "4173",
      APP_ORIGIN: "http://127.0.0.1:4173",
      ALLOW_DEV_AUTH: "true",
      DATA_DIR: process.env.E2E_DATA_DIR ?? "/tmp/kkuro-browser-test",
      NODE_ENV: "test",
    },
  },
});
