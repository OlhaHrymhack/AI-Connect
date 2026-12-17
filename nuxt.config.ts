import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: ['@pinia/nuxt', '@nuxt/eslint'],
  css: ['~/assets/css/main.css'],
  devtools: { enabled: false },
  telemetry: false,
  // Server-only values; NUXT_* environment variables override them at runtime.
  runtimeConfig: {
    openaiApiKey: '',
    openaiModel: '',
    openaiBaseUrl: '',
    priceInputPerMtok: '',
    priceOutputPerMtok: '',
    allowedOrigin: '',
    turnKeyId: '',
    turnApiToken: '',
    aiGlobalPerHour: 120,
    aiGlobalPerDay: 600,
    // /ops is off unless opsEnabled is "true" and opsToken has at least 16 characters (ADR-018).
    opsEnabled: '',
    opsToken: '',
  },
  $development: { runtimeConfig: { allowedOrigin: 'http://localhost:3000' } },
  nitro: { experimental: { websocket: true }, errorHandler: '~~/server/error.ts' },
  routeRules: {
    '/**': {
      headers: {
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "frame-ancestors 'none'",
        'Permissions-Policy': 'camera=(self), microphone=(self)',
      },
    },
  },
  typescript: { strict: true },
  vite: { plugins: [tailwindcss()], envDir: false },
})
