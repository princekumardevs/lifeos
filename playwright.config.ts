import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:3127";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  webServer: {
    command: "npm run dev -- --port 3127",
    url: baseURL,
    reuseExistingServer: false,
    // Process variables take priority over .env files. Even a mistaken
    // cloud request can only target a non-service loopback port.
    env: {
      APP_ORIGIN: baseURL,
      OWNER_EMAIL: "",
      SUPABASE_PUBLISHABLE_KEY: "",
      SUPABASE_URL: "http://127.0.0.1:1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    timeout: 120000,
  },
  use: {
    baseURL,
    viewport: { width: 390, height: 844 },
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
