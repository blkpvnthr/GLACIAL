import { configDefaults, defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GLACIAL web app. Standalone — no BLKPVNTHR.OS dependency.
// The C-Engine trading gateway is reached via the GLACIAL backend (same-origin
// `/trading-api` in dev → backend mediates auth + tenant scoping). In production the
// backend/nginx proxies this; the browser never holds a gateway URL as a trust boundary.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // Vitest runs UNIT tests only; the Playwright acceptance suite under e2e/ is a separate runner
  // (`npm run e2e`) and must not be collected by vitest (its *.spec.ts would otherwise be picked up).
  test: {
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
  server: {
    proxy: {
      // Dev-only convenience: proxy to the local GLACIAL backend (M1.6 read-only).
      '/trading-api': {
        target: process.env.VITE_TRADING_API_TARGET ?? 'http://127.0.0.1:8793',
        changeOrigin: true,
        ws: true,
        rewrite: (p) => p.replace(/^\/trading-api/, ''),
      },
      '/api': {
        target: process.env.VITE_GLACIAL_API_TARGET ?? 'http://127.0.0.1:8080',
        changeOrigin: true,
        // The Observatory live-telemetry proxy (/api/observatory/runs/{id}/events) upgrades
        // to a WebSocket; the dev proxy must forward the upgrade to the GLACIAL backend.
        ws: true,
      },
    },
  },
})
