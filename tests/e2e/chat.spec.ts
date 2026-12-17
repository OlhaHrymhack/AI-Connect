import { expect, test, type Browser, type Page } from '@playwright/test'
import { ui } from './ui'

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map(context => context.close()))
})

async function pair(browser: Browser, guestName = 'John') {
  const open = async () => (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage()
  const host = await open()
  await host.goto('/')
  await host.getByLabel(ui('entry.name')).fill('Olena')
  await host.getByRole('button', { name: ui('home.create') }).click()
  await expect(host.getByTestId('status')).toHaveAttribute('data-status', 'waiting')
  await host.getByRole('button', { name: ui('invite.copy') }).click()
  const invite = await host.evaluate(() => navigator.clipboard.readText())
  expect(invite).toBe(host.url())

  const guest = await open()
  await guest.goto(invite)
  await guest.getByLabel(ui('entry.name')).fill(guestName)
  await guest.getByRole('button', { name: ui('entry.join') }).click()
  for (const page of [host, guest]) await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'connected')
  return { host, guest }
}

const say = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Повідомлення' }).fill(text)
  await page.getByRole('button', { name: ui('chat.send') }).click()
}

// This spec creates exactly as many rooms as one address may (5): share a room before adding a test.
test('two participants chat, markup stays text and a reload keeps the history', async ({ browser }) => {
  const { host, guest } = await pair(browser)
  const markup = '<img src=x onerror="window.pwned=1">'
  await say(host, 'Привіт')
  await say(guest, markup)
  for (const page of [host, guest]) {
    await expect(page.getByTestId('message')).toHaveCount(2)
    await expect(page.getByTestId('message').last()).toContainText(markup)
  }
  expect(await host.evaluate(() => 'pwned' in window)).toBe(false)
  await expect(host.getByRole('textbox', { name: 'Повідомлення' })).toHaveAttribute('maxlength', '1000')

  await guest.reload()
  await expect(guest.getByTestId('message')).toHaveCount(2)
  await expect(guest.getByTestId('status')).toHaveAttribute('data-status', 'connected')
})

test('a lost network is shown on both sides and recovers', async ({ browser }) => {
  const { host, guest } = await pair(browser)
  // Establish a complete round trip before interrupting the connection.
  await say(guest, 'before')
  for (const page of [host, guest]) await expect(page.getByTestId('message')).toContainText('before')
  await guest.context().setOffline(true)
  await expect(guest.getByTestId('status')).toHaveAttribute('data-status', 'disconnected')
  await expect(host.getByTestId('status')).toHaveAttribute('data-status', 'disconnected')
  await guest.context().setOffline(false)
  for (const page of [host, guest]) await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'connected')
  await say(guest, 'back')
  for (const page of [host, guest]) {
    await expect(page.getByTestId('message')).toHaveCount(2)
    await expect(page.getByTestId('message').filter({ hasText: 'back' })).toHaveCount(1)
  }
})

test('consent can be switched in the room', async ({ browser }) => {
  const { host } = await pair(browser)
  const consent = host.getByRole('checkbox')
  await expect(consent).not.toBeChecked()
  await consent.click()
  await expect(host.getByText(`${ui('room.consentState')}: ${ui('room.on')}`)).toBeVisible()
  await expect(consent).toBeChecked()
  await host.reload()
  await expect(host.getByRole('checkbox')).toBeChecked()
  await host.getByRole('checkbox').click()
  await expect(host.getByText(`${ui('room.consentState')}: ${ui('room.off')}`)).toBeVisible()
  await expect(host.getByRole('checkbox')).not.toBeChecked()
})

test('the same access opened twice replaces the older window', async ({ browser }) => {
  const { host } = await pair(browser)
  const access = await host.evaluate(() => JSON.stringify({ ...sessionStorage }))
  const second = await host.context().newPage()
  await second.goto('/')
  await second.evaluate((data) => { Object.entries(JSON.parse(data) as Record<string, string>).forEach(([k, v]) => sessionStorage.setItem(k, v)) }, access)
  await second.goto(host.url())
  await expect(host.getByTestId('status')).toHaveAttribute('data-status', 'error')
  await expect(host.getByRole('alert')).toContainText('іншому вікні')
  await expect(second.getByTestId('status')).toHaveAttribute('data-status', 'connected')
})

test('the room fits 375px and 1440px', async ({ browser }) => {
  const { host, guest } = await pair(browser, 'W'.repeat(40))
  await say(guest, 'a'.repeat(300))
  await expect(host.getByTestId('message')).toHaveCount(1)
  for (const width of [375, 1440]) {
    await host.setViewportSize({ width, height: 900 })
    const overflow = await host.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `${width}px`).toBe(0)
    await host.screenshot({ path: `test-results/screens/room-${width}.png`, fullPage: true })
  }
})
