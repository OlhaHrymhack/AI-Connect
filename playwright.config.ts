import { defineConfig, devices } from '@playwright/test'
import { testAiEnv } from './tests/env'

const APP = 'http://127.0.0.1:4310'
const SPIKE = 'http://127.0.0.1:4311'
// Rooms per IP are limited and every test comes from 127.0.0.1, so room-heavy specs get their own server.
const COPILOT = 'http://127.0.0.1:4315'
const TRANSLATION = 'http://127.0.0.1:4314'
const CALL = 'http://127.0.0.1:4313'
const CHAT = 'http://127.0.0.1:4312'
const I18N = 'http://127.0.0.1:4317'
const VOICE = 'http://127.0.0.1:4318'
const OPS = 'http://127.0.0.1:4319'
// A test-only value for the local ops server (ADR-018); never a real credential.
const OPS_TEST_TOKEN = 'e2e-ops-token-0123456789'

const app = (url: string, baseUrl?: string, extraEnv: Record<string, string> = {}) => ({
  command: 'node .output/server/index.mjs',
  url: `${url}/api/health`,
  reuseExistingServer: false,
  env: { ...testAiEnv(baseUrl),
    NUXT_PRICE_INPUT_PER_MTOK: url === COPILOT ? '2' : '',
    NUXT_PRICE_OUTPUT_PER_MTOK: url === COPILOT ? '4' : '',
    NUXT_TURN_KEY_ID: '', NUXT_TURN_API_TOKEN: '', HOST: '127.0.0.1', PORT: new URL(url).port, NUXT_ALLOWED_ORIGIN: url, ...extraEnv },
})

export default defineConfig({
  testDir: 'tests/e2e',
  // The JSON file is the record of the last run for review and handoff.
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e.json' }]],
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  use: { baseURL: APP, locale: 'uk-UA' },
  projects: [
    {
      name: 'call',
      testMatch: 'call.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: CALL,
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
      },
    },
    { name: 'chromium', use: devices['Desktop Chrome'], testIgnore: ['chat.spec.ts', 'call.spec.ts', 'translation.spec.ts', 'copilot.spec.ts', 'i18n.spec.ts', 'voice.spec.ts', 'ops-on.spec.ts', 'ops-ui.spec.ts'] },
    { name: 'copilot', use: { ...devices['Desktop Chrome'], baseURL: COPILOT }, testMatch: 'copilot.spec.ts' },
    { name: 'translation', use: { ...devices['Desktop Chrome'], baseURL: TRANSLATION }, testMatch: 'translation.spec.ts' },
    { name: 'chat', use: { ...devices['Desktop Chrome'], baseURL: CHAT }, testMatch: 'chat.spec.ts' },
    { name: 'ops', use: { ...devices['Desktop Chrome'], baseURL: OPS }, testMatch: /ops-(on|ui)\.spec\.ts/ },
    { name: 'i18n', use: { ...devices['Desktop Chrome'], baseURL: I18N }, testMatch: 'i18n.spec.ts' },
    {
      name: 'voice',
      testMatch: 'voice.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: VOICE,
        launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
      },
    },
  ],
  webServer: [
    app(APP),
    app(CHAT),
    app(I18N),
    app(VOICE),
    app(OPS, undefined, { NUXT_OPS_ENABLED: 'true', NUXT_OPS_TOKEN: OPS_TEST_TOKEN }),
    app(CALL),
    app(TRANSLATION),
    app(COPILOT, 'http://127.0.0.1:4398/v1'),
    {
      command: 'node tests/fixtures/spike/.output/server/index.mjs',
      url: `${SPIKE}/status`,
      reuseExistingServer: false,
      env: { HOST: '127.0.0.1', PORT: '4311' },
    },
  ],
})
