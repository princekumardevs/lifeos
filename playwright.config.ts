import { defineConfig } from "@playwright/test";
const baseURL = "http://127.0.0.1:3127";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  webServer: [{
    command: "npm run dev -- --port 3127",
    url: baseURL,
    reuseExistingServer: false,
    // Process variables take priority over .env files. Even a mistaken
    // cloud request can only target a non-service loopback port.
    env: {
      APP_ORIGIN: baseURL,
      FITTRACK_API_URL: "",
      FITTRACK_INTEGRATION_TOKEN: "",
      OWNER_EMAIL: "",
      SUPABASE_PUBLISHABLE_KEY: "",
      SUPABASE_URL: "http://127.0.0.1:1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    timeout: 120000,
  }, {
    // Use the built shell for session and origin checks, with no live provider.
    command: "npm start -- --hostname 127.0.0.1 --port 3128",
    url: "http://127.0.0.1:3128",
    reuseExistingServer: false,
    env: {
      APP_ORIGIN: "http://127.0.0.1:3128/",
      FITTRACK_API_URL: "",
      FITTRACK_INTEGRATION_TOKEN: "",
      OWNER_EMAIL: "owner@example.invalid",
      SUPABASE_PUBLISHABLE_KEY: "synthetic",
      SUPABASE_URL: "http://127.0.0.1:1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  }],
  use: {
    baseURL,
    viewport: { width: 390, height: 844 },
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
