import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'
import { testAiEnv } from '../env'
import { ui } from './ui'

const required = {
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "frame-ancestors 'none'",
  'permissions-policy': 'camera=(self), microphone=(self)',
}

test('page, assets, API, and rejected POSTs have security headers and enforce origin before auth', async ({ request, baseURL }) => {
  const home = await request.get('/')
  const asset = (await home.text()).match(/"([^"]*\/_nuxt\/[^"]+\.js)"/)?.[1]
  expect(asset).toBeTruthy()
  for (const response of [home, await request.get(asset!), await request.get('/api/health')]) {
    expect(response.ok()).toBe(true)
    expect(response.headers()).toMatchObject(required)
  }
  for (const path of ['/api/rooms', '/api/rooms/aaaaaaaaaaaa/join', '/api/ai/translate', '/api/ai/assistant']) {
    for (const origin of ['https://evil.example', '']) {
      const response = await request.post(path, { headers: { origin }, data: {} })
      expect(response.status(), path).toBe(403)
      expect(response.headers()).toMatchObject(required)
    }
    if (path.startsWith('/api/ai/')) {
      const response = await request.post(path, { headers: { origin: baseURL! }, data: {} })
      expect(response.status()).toBe(401)
      expect(await response.json()).toEqual({ code: 'UNAUTHORIZED', message: expect.any(String) })
    }
  }
})

test('production logs omit private fields across room creation, WS chat and failed upstream calls', async ({ page }) => {
  const origin = 'http://127.0.0.1:4316'
  const name = 'PrivateNameZZ'
  const message = 'PrivateMessageZZ'
  const env = testAiEnv('http://127.0.0.1:4397/v1')
  let calls = 0
  const fake = createServer((req, res) => {
    req.resume()
    calls++
    res.writeHead(503, { 'content-type': 'text/plain' }).end('PrivateUpstreamZZ ' + message)
  })
  fake.listen(4397, '127.0.0.1')
  await once(fake, 'listening')
  const child = spawn(process.execPath, ['.output/server/index.mjs'], {
    env: { ...env, OPENAI_LOG: 'debug', HOST: '127.0.0.1', PORT: '4316', NUXT_ALLOWED_ORIGIN: origin },
  })
  const exited = once(child, 'close')
  let logs = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => logs += chunk)
  let token: string
  try {
    await expect.poll(() => logs.includes('Listening')).toBe(true)
    expect((await page.request.post(origin + '/api/rooms', { data: { name } })).status()).toBe(403)
    await page.goto(origin + '/demo')
    const created = page.waitForResponse(r => r.url().endsWith('/api/rooms'))
    await page.route('**/api/rooms', route => route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), name }) }))
    await page.getByRole('button', { name: 'Почати демо' }).click()
    token = (await (await created).json()).token
    expect(token).toBeTruthy()
    await page.getByRole('checkbox').click()
    await page.getByRole('button', { name: 'Тема', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Не вдалося')
    await page.getByRole('textbox', { name: 'Повідомлення' }).fill(message)
    await page.getByRole('button', { name: ui('chat.send'), exact: true }).click()
    await expect(page.getByTestId('message').last()).toContainText('Помилка перекладу')
    expect(calls).toBe(2)
  }
  finally {
    await page.close()
    child.kill('SIGKILL')
    fake.closeAllConnections()
    fake.close()
    await exited
  }
  const lines = logs.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
  // Every JSON line is either a request log or an AI request log (T-027, ADR-018), nothing else.
  const rows = lines.filter(line => line.event === undefined)
  const aiRows = lines.filter(line => line.event === 'ai.request')
  expect(rows.length + aiRows.length).toBe(lines.length)
  for (const status of [201, 403])
    expect(rows).toContainEqual({ method: 'POST', status, durationMs: expect.any(Number), requestId: expect.stringMatching(/^[a-f0-9-]{36}$/) })
  expect(new Set(rows.map(row => row.requestId)).size).toBe(rows.length)
  // The failed upstream calls were logged, with exactly the allowed fields: no text, no names, no ids of rooms.
  expect(aiRows.length).toBeGreaterThan(0)
  for (const row of aiRows) {
    expect(Object.keys(row).sort()).toEqual(['event', 'inputTokens', 'latencyMs', 'level', 'op', 'outcome', 'outputTokens', 'roomHash', 'traceId', 'ts'].concat('reason' in row ? ['reason'] : []).sort())
    expect(row).toMatchObject({ level: 'info', traceId: expect.stringMatching(/^[0-9a-f]{32}$/), roomHash: expect.stringMatching(/^[0-9a-f]{12}$/), outcome: expect.stringMatching(/^(ok|error|cancelled|rejected)$/) })
  }
  expect(new Set(aiRows.map(row => row.traceId)).size).toBe(aiRows.length)
  for (const value of [name, message, token, env.NUXT_OPENAI_API_KEY, 'authorization', 'bearer ', 'PrivateUpstreamZZ'])
    expect(logs.toLowerCase()).not.toContain(value.toLowerCase())
})
