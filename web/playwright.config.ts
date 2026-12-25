import { defineConfig } from '@playwright/test'

// Needs the production build behind Caddy: make e2e starts it, or set
// E2E_BASE_URL for one somewhere else.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: process.env.CI !== undefined,
  // The accessibility tests go through many pages, and CI is slower than a laptop.
  timeout: 90_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:8088',
    timezoneId: 'Asia/Jakarta',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'pages', testIgnore: 'limits.spec.ts' },
    // Uses up the sign-ins of this address, so nothing can run next to it.
    { name: 'limits', testMatch: 'limits.spec.ts', dependencies: ['pages'] },
  ],
})
