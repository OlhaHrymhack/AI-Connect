import { expect, test } from '@playwright/test'

// Runs against the server started with NUXT_OPS_ENABLED=true and the test-only token (playwright.config.ts).
const TOKEN = 'e2e-ops-token-0123456789'

async function connect(page: import('@playwright/test').Page, token: string) {
  await page.goto('/ops')
  await page.getByTestId('ops-token').fill(token)
  await page.getByTestId('ops-connect').click()
}

test('a wrong token shows the authorization error and no data, and the token never reaches the URL', async ({ page }) => {
  await connect(page, 'a-wrong-token-0123456789')
  await expect(page.getByTestId('ops-state')).toHaveAttribute('data-status', 'unauthorized')
  await expect(page.getByTestId('ops-health')).toHaveCount(0)
  await expect(page.getByTestId('ops-traces')).toHaveCount(0)
  await expect(page.getByTestId('ops-token')).toHaveValue('')
  expect(page.url()).toMatch(/\/ops$/)
})

test('the right token shows live data without room ids or names, and keeps the token out of storage and the URL', async ({ page, request, baseURL }) => {
  const name = 'Private Person Name'
  const created = await request.post('/api/rooms', { headers: { origin: baseURL! }, data: { name, language: 'uk', consentToAi: false } })
  const access = await created.json()

  await connect(page, TOKEN)
  await expect(page.getByTestId('ops-state')).toHaveAttribute('data-status', 'live')
  await expect(page.getByTestId('ops-health')).toBeVisible()
  await expect(page.getByTestId('ops-breaker')).toBeVisible()
  await expect(page.getByTestId('ops-rooms')).toBeVisible()
  expect(page.url()).toMatch(/\/ops$/)
  await expect(page.getByTestId('ops-token')).toHaveValue('')

  const text = await page.locator('body').innerText()
  const html = await page.content()
  for (const secret of [name, access.roomId, access.token, access.participantId, TOKEN]) {
    expect(text).not.toContain(secret)
    expect(html).not.toContain(secret)
  }
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]))
  expect(stored).not.toContain(TOKEN)
})

test('leaving the page closes the stream and no further requests follow', async ({ page }) => {
  const streams: string[] = []
  page.on('request', request => { if (request.url().includes('/api/ops/stream')) streams.push(request.url()) })
  await connect(page, TOKEN)
  await expect(page.getByTestId('ops-state')).toHaveAttribute('data-status', 'live')
  expect(streams).toHaveLength(1)
  expect(streams[0]).not.toContain('?')
  await page.goto('/')
  // The stream sends every 5 s: wait longer than that and make sure nothing new was asked for.
  await page.waitForTimeout(6500)
  expect(streams).toHaveLength(1)
})

test('disconnect stops the updates and removes the data', async ({ page }) => {
  await connect(page, TOKEN)
  await expect(page.getByTestId('ops-state')).toHaveAttribute('data-status', 'live')
  await page.getByTestId('ops-disconnect').click()
  await expect(page.getByTestId('ops-state')).toHaveAttribute('data-status', 'idle')
  await expect(page.getByTestId('ops-health')).toHaveCount(0)
})
