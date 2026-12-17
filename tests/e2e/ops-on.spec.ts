import { expect, test } from '@playwright/test'

// Runs against a server started with NUXT_OPS_ENABLED=true and this test-only token (playwright.config.ts).
const token = 'e2e-ops-token-0123456789'
const secured = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "frame-ancestors 'none'" }

test('ops needs the token in a header: no token, a wrong token or a token in the URL gets 401', async ({ request }) => {
  for (const path of ['/api/ops/snapshot', '/api/ops/stream']) {
    expect((await request.get(path)).status(), path).toBe(401)
    expect((await request.get(path, { headers: { 'x-ops-token': 'wrong-token-value-000' } })).status(), path).toBe(401)
    expect((await request.get(`${path}?token=${token}`)).status(), path).toBe(401)
    expect((await request.get(`${path}?x-ops-token=${token}`, { headers: { authorization: 'Bearer nope' } })).status(), path).toBe(401)
  }
})

test('a valid token returns the snapshot, which carries no names, tokens or full room ids', async ({ request, baseURL }) => {
  const name = 'Private Person Name'
  const created = await request.post('/api/rooms', { headers: { origin: baseURL! }, data: { name, language: 'uk', consentToAi: false } })
  expect(created.status()).toBe(201)
  const access = await created.json()

  for (const headers of [{ 'x-ops-token': token }, { authorization: `Bearer ${token}` }] as Array<Record<string, string>>) {
    const response = await request.get('/api/ops/snapshot', { headers })
    expect(response.status()).toBe(200)
    expect(response.headers()).toMatchObject({ ...secured, 'cache-control': 'no-store' })
    const text = await response.text()
    for (const secret of [name, access.roomId, access.token, access.participantId, token]) expect(text).not.toContain(secret)
    const body = JSON.parse(text)
    expect(body.health).toMatchObject({ rooms: expect.any(Number), sockets: expect.any(Number) })
    expect(body.ai).toMatchObject({ breaker: 'closed', summary: { requests: expect.any(Number) } })
    expect(body.rooms.some((r: { roomHash: string }) => /^[0-9a-f]{12}$/.test(r.roomHash))).toBe(true)
    expect(body.ai.events.length).toBeLessThanOrEqual(100)
  }
})

test('the stream sends a snapshot at once and stops when the client leaves', async ({ baseURL }) => {
  const controller = new AbortController()
  const response = await fetch(`${baseURL}/api/ops/stream`, { headers: { 'x-ops-token': token }, signal: controller.signal })
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toContain('text/event-stream')
  const reader = response.body!.getReader()
  const first = new TextDecoder().decode((await reader.read()).value)
  expect(first.startsWith('event: snapshot\ndata: {')).toBe(true)
  controller.abort()
  await reader.cancel().catch(() => {})
})
