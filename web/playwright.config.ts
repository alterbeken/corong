import { defineConfig } from '@playwright/test'

// Needs a running stack: make dev, or E2E_BASE_URL for one somewhere else.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: process.env.CI !== undefined,
  // The accessibility tests go through many pages, and CI is slower than a laptop.
  timeout: 90_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    timezoneId: 'Asia/Jakarta',
    trace: 'retain-on-failure',
  },
})
