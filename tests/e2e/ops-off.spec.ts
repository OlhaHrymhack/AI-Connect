import { expect, test } from '@playwright/test'

// The default test server runs without NUXT_OPS_ENABLED: the ops routes must look absent.
const headers = { 'x-ops-token': 'e2e-ops-token-0123456789', authorization: 'Bearer e2e-ops-token-0123456789' }
const secured = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "frame-ancestors 'none'" }

test('ops routes answer 404 while disabled, even with a token, and keep the security headers', async ({ request }) => {
  for (const path of ['/api/ops/snapshot', '/api/ops/stream']) {
    for (const extra of [{}, headers]) {
      const response = await request.get(path, { headers: extra })
      expect(response.status(), path).toBe(404)
      expect(response.headers()).toMatchObject({ ...secured, 'cache-control': 'no-store' })
    }
  }
})

test('health keeps its status and commit and adds only counters', async ({ request }) => {
  const response = await request.get('/api/health')
  expect(response.headers()).toMatchObject(secured)
  const body = await response.json()
  expect(body).toMatchObject({ status: 'ok', rooms: expect.any(Number), sockets: expect.any(Number), heapMb: expect.any(Number) })
  expect(Object.keys(body).sort()).toEqual(['aiGlobal', 'commit', 'eventLoopLagMs', 'heapMb', 'rooms', 'sockets', 'status', 'uptimeSec'])
  expect(body.aiGlobal).toMatchObject({ hourLimit: 120, dayLimit: 600 })
})
