import { defineConfig, devices } from '@playwright/test'

// E2E: por defecto contra el servidor local (npm run dev con DATABASE_URL).
// Para producción: E2E_BASE_URL=https://finanzapp.netlify.app npx playwright test
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5173',
    channel: process.env.PW_CHANNEL ?? 'chrome',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'movil', use: { ...devices['Pixel 7'], channel: process.env.PW_CHANNEL ?? 'chrome' } },
    { name: 'escritorio', use: { viewport: { width: 1366, height: 860 } } },
  ],
})
