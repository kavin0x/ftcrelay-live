import { defineConfig } from "@playwright/test";

export default defineConfig({
  testMatch: "e2e/**/*.play.ts",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173",
    channel: "chrome",
  },
});
