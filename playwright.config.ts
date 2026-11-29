import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  timeout: 45_000,
  use: { ...devices['iPhone 13'], baseURL: 'http://127.0.0.1:5174', trace: 'off', screenshot: 'off' },
  webServer: {
    command: 'npx tsx tests/browser/server.ts',
    url: 'http://127.0.0.1:5174', timeout: 120_000,
  },
})
