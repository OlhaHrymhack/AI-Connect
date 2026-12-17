import { expect, test, type Page } from '@playwright/test'
import { ui } from './ui'

const enter = async (page: Page, name: string, button: string) => {
  await page.getByLabel(ui('entry.name')).fill(name)
  await page.getByRole('button', { name: button }).click()
}

test('host creates a room, a guest joins by link, a third person is refused', async ({ page, browser }) => {
  await page.goto('/')
  await page.getByRole('button', { name: ui('home.create') }).click()
  await expect(page.getByRole('alert')).toContainText('1–40')

  await expect(page.getByRole('checkbox')).not.toBeChecked()
  await enter(page, 'Olena', ui('home.create'))
  await expect(page).toHaveURL(/\/room\/[a-z2-7]{12}$/)
  const invite = await page.getByTestId('invite-link').innerText()
  expect(invite).toBe(page.url())
  const stored = await page.evaluate(() => ({ tab: JSON.stringify(sessionStorage), shared: localStorage.length }))
  expect(stored.shared).toBe(0)
  expect(stored.tab).toContain('token')

  const guest = await (await browser.newContext()).newPage()
  await guest.goto(invite)
  await enter(guest, 'John', ui('entry.join'))
  await expect(guest.getByTestId('invite-link')).toBeVisible()
  expect(guest.url()).toBe(invite)

  const third = await (await browser.newContext()).newPage()
  await third.goto(invite)
  await enter(third, 'Eve', ui('entry.join'))
  await expect(third.getByRole('alert')).toContainText('Кімната заповнена')
})

test('an unknown room is reported as not found', async ({ page }) => {
  await page.goto('/room/aaaaaaaaaaaa')
  await enter(page, 'John', ui('entry.join'))
  await expect(page.getByRole('alert')).toContainText('404')
})

test('the API rejects a foreign or missing origin and an oversized body', async ({ request, baseURL }) => {
  const data = { name: 'x', language: 'en' }
  expect((await request.post('/api/rooms', { data })).status()).toBe(403)
  expect((await request.post('/api/rooms', { data, headers: { origin: 'https://evil.example' } })).status()).toBe(403)
  const big = await request.post('/api/rooms', { data: { ...data, pad: 'x'.repeat(9000) }, headers: { origin: baseURL! } })
  expect(big.status()).toBe(400)
})

test('nothing can be submitted before the page is interactive', async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
  await page.goto('/')
  await expect(page.getByRole('button', { name: ui('home.create') })).toBeDisabled()
  await expect(page.getByRole('button', { name: ui('home.join') })).toBeDisabled()
})

for (const width of [375, 1440]) {
  test(`the lobby fits ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBe(0)
    const external: string[] = []
    page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1')) external.push(r.url()) })
    await page.reload({ waitUntil: 'networkidle' })
    expect(external).toEqual([])
    await page.screenshot({ path: `test-results/screens/lobby-${width}.png`, fullPage: true })
  })
}
