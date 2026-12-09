import { defineConfig, devices } from '@playwright/test'

/**
 * GLACIAL ATLAS Quantum Observatory — browser acceptance suite.
 *
 * Targets the ALREADY-RUNNING live stack (vite :5173 → GLACIAL backend :8080 → atlas-serve :8099).
 * There is intentionally NO `webServer` block: the servers are managed out of band (vite is started
 * with VITE_DEV_AUTH_BYPASS=1 so /quantum-observatory renders without Supabase; the backend runs
 * dev-anon). The suite only drives the running baseURL and asserts genuine rendered behaviour.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  // Experiments are ms-fast but the UI polls (telemetry 5s, history 20s, caps 60s) and the live
  // submit→stream→recorded-playback transition takes a few polls; give the suite generous headroom.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
})
