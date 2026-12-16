import { defineConfig, devices } from '@playwright/test'
import { testAiEnv } from './tests/env'

const APP = 'http://127.0.0.1:4310'
const SPIKE = 'http://127.0.0.1:4311'

export default defineConfig({
  testDir: 'tests/e2e',
  // The JSON file is the record of the last run for review and handoff.
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e.json' }]],
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  use: { baseURL: APP },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: [
    {
      command: 'node .output/server/index.mjs',
      url: `${APP}/api/health`,
      reuseExistingServer: false,
      env: { ...testAiEnv(), HOST: '127.0.0.1', PORT: '4310', NUXT_ALLOWED_ORIGIN: APP },
    },
    {
      command: 'node tests/fixtures/spike/.output/server/index.mjs',
      url: `${SPIKE}/status`,
      reuseExistingServer: false,
      env: { HOST: '127.0.0.1', PORT: '4311' },
    },
  ],
})
