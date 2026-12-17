import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, test, type Page } from '@playwright/test'
import type { RoomAccess } from '../../shared/contracts/rest'
import { ui, uiIn } from './ui'

async function say(page: Page, text: string, locale: 'uk' | 'en' = 'uk') {
  await page.getByRole('textbox', { name: uiIn(locale, 'chat.input') }).fill(text)
  await page.getByRole('button', { name: uiIn(locale, 'chat.send'), exact: true }).click()
}

test('translation follows recipient language, manual retry is authenticated and the original survives', async ({ page, browser, request, baseURL }) => {
  let calls = 0
  let release!: () => void
  const wait = new Promise<void>((resolve) => { release = resolve })
  const fake = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    calls++
    if (calls === 1) await wait
    if (calls === 2) return res.writeHead(503).end('{}')
    const english = JSON.parse(body).instructions.includes('English')
    const text = JSON.stringify({ translatedText: english ? 'Hello' : 'Добрий вечір', detectedLanguage: english ? 'uk' : 'en' })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ object: 'response', status: 'completed', output: [
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] },
    ] }))
  })
  fake.listen(4399, '127.0.0.1')
  await once(fake, 'listening')
  const guest = await browser.newPage()
  try {
    await page.goto('/')
    await page.getByLabel(ui('entry.name')).fill('Olena')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: ui('home.create') }).click()
    await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'waiting')
    await say(page, 'Привіт')
    await expect(page.getByTestId('message')).toContainText('Співрозмовник не в мережі')
    expect(calls).toBe(0)
    await guest.goto(page.url())
    await guest.getByLabel(ui('entry.name')).fill('John')
    await guest.getByRole('button', { name: /English/ }).click()
    await guest.getByRole('checkbox').check()
    // Choosing English above also switched this participant's interface to English.
    await guest.getByRole('button', { name: uiIn('en', 'entry.join') }).click()
    await expect(guest.getByTestId('message')).toContainText('Привіт')
    const retry = page.waitForRequest(r => r.url().endsWith('/api/ai/translate'))
    await page.getByRole('button', { name: 'Перекласти', exact: true }).click()
    const sent = await retry
    const data = sent.postDataJSON()
    const headers = { origin: baseURL!, authorization: sent.headers().authorization! }
    const endpoint = '/api/ai/translate'
    await expect(guest.locator('[data-translation="pending"]')).toBeVisible()
    await expect(guest.getByTestId('message')).toContainText('Привіт')
    expect((await request.post(endpoint, { data, headers })).status()).toBe(409)
    expect((await request.post(endpoint, { data, headers: { origin: baseURL! } })).status()).toBe(401)
    expect((await request.post(endpoint, { data, headers: { ...headers, origin: 'https://invalid.example' } })).status()).toBe(403)
    expect((await request.post(endpoint, { data: { ...data, text: 'other' }, headers })).status()).toBe(400)
    const other = await request.post('/api/rooms', { data: { name: 'other', language: 'en' }, headers: { origin: baseURL! } })
    const access = await other.json() as RoomAccess
    expect((await request.post(endpoint, { data, headers: { ...headers, authorization: 'Bearer ' + access.token } })).status()).toBe(401)
    release()
    await expect(guest.getByText('Hello', { exact: true })).toBeVisible()
    await expect(guest.getByTestId('message')).toHaveCount(1)
    await guest.getByRole('button', { name: uiIn('en', 'message.showOriginal') }).click()
    await expect(guest.getByTestId('message')).toContainText('Привіт')
    expect((await request.post(endpoint, { data, headers })).status()).toBe(409)
    await say(guest, 'Good evening', 'en')
    await expect(page.getByTestId('message').last()).toContainText('Good evening')
    await page.getByRole('button', { name: 'Повторити переклад' }).click()
    await expect(page.getByText('Добрий вечір', { exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByText('Добрий вечір', { exact: true })).toBeVisible()
    await expect(page.getByTestId('message')).toHaveCount(2)
    expect(calls).toBe(3)
  }
  finally {
    release()
    fake.closeAllConnections()
    fake.close()
    await guest.close()
  }
})

test('two active rooms keep chat and restored histories separate', async ({ browser }) => {
  const enter = async (name: string) => {
    const page = await browser.newPage()
    await page.goto('/')
    await page.getByLabel(ui('entry.name')).fill(name)
    await page.getByRole('button', { name: ui('home.create') }).click()
    await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'waiting')
    return page
  }
  const a = await enter('Host A')
  const b = await enter('Host B')
  try {
    expect(a.url()).not.toBe(b.url())
    await say(a, 'Private A')
    await say(b, 'Private B')
    for (const [page, text] of [[a, 'Private A'], [b, 'Private B']] as const) {
      await expect(page.getByTestId('message')).toHaveCount(1)
      await expect(page.getByTestId('message')).toContainText(text)
      await page.reload()
      await expect(page.getByTestId('message')).toHaveCount(1)
      await expect(page.getByTestId('message')).toContainText(text)
    }
  }
  finally {
    await Promise.all([a.close(), b.close()])
  }
})
