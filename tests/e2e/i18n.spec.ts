import { expect, test } from '@playwright/test'
import { messages } from '../../src/shared/i18n/messages'
import { ui } from './ui'

const en = (key: keyof typeof messages.en) => messages.en[key]

test('the server renders the language from Accept-Language before any script runs', async ({ request }) => {
  const english = await (await request.get('/', { headers: { 'accept-language': 'en-US,en;q=0.9' } })).text()
  expect(english).toContain(en('hero.title'))
  expect(english).toMatch(/<html[^>]*\blang="en"/)
  const ukrainian = await (await request.get('/', { headers: { 'accept-language': 'uk-UA,uk;q=0.9' } })).text()
  expect(ukrainian).toContain(ui('hero.title'))
  expect(ukrainian).toMatch(/<html[^>]*\blang="uk"/)
})

test('an English browser starts in English and a Ukrainian one in Ukrainian', async ({ browser }) => {
  const english = await browser.newContext({ locale: 'en-US' })
  const page = await english.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: en('hero.title') })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await english.close()

  const ukrainian = await browser.newContext({ locale: 'uk-UA' })
  const other = await ukrainian.newPage()
  await other.goto('/')
  await expect(other.getByRole('heading', { name: ui('hero.title') })).toBeVisible()
  await expect(other.locator('html')).toHaveAttribute('lang', 'uk')
  await ukrainian.close()
})

test('the switch changes the language at once and the choice survives a reload', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: ui('hero.title') })).toBeVisible()
  await page.getByTestId('locale-en').click()
  await expect(page.getByRole('heading', { name: en('hero.title') })).toBeVisible()
  await expect(page.getByTestId('locale-en')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel(en('entry.name'))).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: en('hero.title') })).toBeVisible()
  await page.getByTestId('locale-uk').click()
  await expect(page.getByRole('heading', { name: ui('hero.title') })).toBeVisible()
})

test('picking the language in the entry form also switches the interface', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: ui('entry.langEn') }).click()
  await expect(page.getByRole('heading', { name: en('hero.title') })).toBeVisible()
  await expect(page.getByRole('button', { name: en('home.create') })).toBeVisible()
})

test('a stored value that is not a language is ignored', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' })
  await context.addInitScript(() => localStorage.setItem('ai-connect:locale', '<img src=x>'))
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: en('hero.title') })).toBeVisible()
  await context.close()
})

test('switching inside a room keeps the room, the link and the connection state', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel(ui('entry.name')).fill('Host')
  await page.getByRole('button', { name: ui('home.create') }).click()
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'waiting')
  const link = await page.getByTestId('invite-link').textContent()
  const roomId = new URL(link!).pathname.split('/').pop()!
  await expect(page.getByText(ui('room.label', { id: roomId }))).toBeVisible()

  await page.getByTestId('locale-en').click()
  await expect(page.getByText(en('room.label').replace('{id}', roomId))).toBeVisible()
  await expect(page.getByTestId('status')).toHaveText(en('room.waiting'))
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'waiting')
  await expect(page.getByTestId('invite-link')).toHaveText(link!)
  await expect(page.getByRole('textbox', { name: en('chat.input') })).toBeVisible()
  await expect(page.getByRole('button', { name: en('chat.send'), exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: en('app.home') })).toBeVisible()
})

test('the demo page and an unknown room speak the chosen language', async ({ page }) => {
  await page.goto('/demo')
  await page.getByTestId('locale-en').click()
  await expect(page.getByRole('button', { name: en('demo.start') })).toBeVisible()
  await expect(page.getByText(en('demo.step1'))).toBeVisible()
  await page.goto('/room/aaaaaaaaaaaa')
  await expect(page.getByRole('heading', { name: en('gate.joinTitle') })).toBeVisible()
})

test('a stored language is applied after hydration and the language selection follows it', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' })
  await context.addInitScript(() => localStorage.setItem('ai-connect:locale', 'uk'))
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: ui('hero.title') })).toBeVisible()
  await expect(page.getByRole('button', { name: ui('entry.langUk') })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: ui('entry.langEn') })).toHaveAttribute('aria-pressed', 'false')
  await page.goto('/demo')
  await expect(page.getByRole('button', { name: ui('demo.langUk') })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: ui('demo.langEn') })).toHaveAttribute('aria-pressed', 'false')
  await context.close()
})
