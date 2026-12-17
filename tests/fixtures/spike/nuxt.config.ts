// Test-only server used by tests/e2e/spike.spec.ts; never deployed.
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  telemetry: false,
  nitro: { experimental: { websocket: true } },
  vite: { envDir: false },
})
