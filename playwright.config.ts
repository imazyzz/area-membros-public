import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// `next dev` on purpose: `next start` forces NODE_ENV=production, where the E2E e-mail route and DEV_PRODUCT_SLUG fallback are off.
// Needs a local Postgres (DATABASE_URL) seeded with `pnpm db:seed` plus a test member; see docs/quality.md.
if (existsSync(".env.test.local")) process.loadEnvFile(".env.test.local");
const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "e2e",
  use: { baseURL: `http://localhost:${port}` },
  webServer: {
    command: `pnpm dev --port ${port}`,
    url: `http://localhost:${port}/entrar`,
    timeout: 120_000,
    reuseExistingServer: false,
    env: { DEV_PRODUCT_SLUG: "produto-base", E2E: "1" },
  },
});
