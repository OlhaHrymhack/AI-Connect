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
    aiGlobalPerHour: 30,
    aiGlobalPerDay: 100,
  },
  $development: { runtimeConfig: { allowedOrigin: 'http://localhost:3000' } },
  nitro: { experimental: { websocket: true } },
  typescript: { strict: true },
  vite: { plugins: [tailwindcss()], envDir: false },
})
