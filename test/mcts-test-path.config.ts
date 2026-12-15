import { defineConfig } from "@playwright/test";
import { resolve } from "node:path";
import base from "../playwright.config";

// MCTS-only path: fixture API plus a second dev server pointed at it.
export default defineConfig({
  ...base,
  use: {
    ...base.use,
    baseURL: "http://127.0.0.1:3110",
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
  },
  testDir: ".",
  testMatch: "mcts-test-path.spec.ts",
  outputDir: "../test-results",
  webServer: [
    {
      cwd: resolve(__dirname, ".."),
      command: "node scripts/mcts-test-api.mjs",
      url: "http://127.0.0.1:3310/health",
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      cwd: resolve(__dirname, ".."),
      command: "npx next dev --hostname 127.0.0.1 --port 3110",
      url: "http://127.0.0.1:3110",
      reuseExistingServer: true,
      timeout: 120_000,
      env: {
        // Keep Next's agent-detection upgrade nudge out of the test server;
        // Playwright has no TTY to answer it and would abort the run.
        AI_AGENT: "",
        // The repo lives on a network share in this workstation; the webpack
        // watcher needs polling there or the dev server never becomes ready.
        WATCHPACK_POLLING: "true",
        CHOKIDAR_USEPOLLING: "true",
        NEXT_DIST_DIR: ".next-mcts",
        NEXT_SERVER_API_URL: "http://127.0.0.1:3310",
      },
    },
  ],
});
