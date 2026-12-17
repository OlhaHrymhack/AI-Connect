// Tests never talk to the real AI provider: fake key, loopback address only.
const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/

export function assertLocalAiUrl(url: string): string {
  if (!LOOPBACK.test(url)) throw new Error(`tests must use a local fake AI server, got "${url}"`)
  return url
}

export function testAiEnv(baseUrl = 'http://127.0.0.1:4399/v1') {
  return {
    NUXT_OPENAI_API_KEY: 'fake-test-key',
    NUXT_OPENAI_BASE_URL: assertLocalAiUrl(baseUrl),
  }
}
