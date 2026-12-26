import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:8080'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // The browser only ever talks to its own origin. In dev Vite forwards
    // /api to the Go server; in prod the host does the same. That keeps the
    // refresh cookie first-party (see docs/adr/001).
    proxy: { '/api': apiTarget },
  },
  // Small files would become data: addresses, which the Content-Security-Policy refuses.
  build: { assetsInlineLimit: 0 },
  test: {
    clearMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'pages',
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
          include: ['src/**/*.test.{ts,tsx}'],
          // CSS imports are empty in tests by default. The contrast test reads this one.
          css: { include: [/tokens\.css/] },
          // Longer than findBy and waitFor may take, see setup.ts.
          testTimeout: 15_000,
        },
      },
      { test: { name: 'worker', environment: 'node', include: ['worker/**/*.test.ts'] } },
    ],
  },
})
