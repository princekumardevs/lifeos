import type { NextConfig } from "next";

// Keep the development badge off the mobile Today button in local preview.
const config: NextConfig = { devIndicators: false };
export default config;
