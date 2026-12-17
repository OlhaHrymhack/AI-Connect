import { expect, test } from '@playwright/test'
import { ui, uiIn } from './ui'

for (const width of [375, 1440]) {
  test(`guide keeps the form, focus and current step at ${width}px`, async ({ page }) => {
    const calls: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) calls.push(request.url())
    })
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => {
        document.body.dataset.mediaRequested = 'yes'
        return Promise.reject(new Error('unexpected media request'))
      }
    })
    await page.setViewportSize({ width, height: 850 })
    await page.goto('/')
    const guide = page.getByTestId('guide')
    await expect(guide).toContainText(ui('guide.start.title'))
    await expect(page.getByRole('button', { name: ui('home.create') })).toBeEnabled()
    await expect(page.getByRole('button', { name: ui('home.join') })).toBeEnabled()
    await expect(page.getByRole('link', { name: ui('hero.demo') })).toHaveAttribute('href', '/demo')
    await page.locator('[name=name]').fill('Olha')
    await page.locator('#code').fill('aaaaaaaaaaaa')
    await guide.getByRole('button', { name: ui('guide.next') }).press('Enter')
    await expect(guide).toContainText(ui('guide.call.title'))
    await page.getByTestId('locale-en').click()
    await expect(guide).toContainText(uiIn('en', 'guide.call.title'))
    await guide.getByRole('button', { name: uiIn('en', 'guide.next') }).press('Space')
    await expect(guide).toContainText(uiIn('en', 'guide.ai.text'))
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await page.keyboard.press('Enter')
    const replay = page.getByRole('button', { name: uiIn('en', 'guide.replay') })
    await expect(replay).toBeFocused()
    await expect(page.locator('[name=name]')).toHaveValue('Olha')
    await expect(page.locator('#code')).toHaveValue('aaaaaaaaaaaa')
    await expect(page.getByRole('checkbox')).not.toBeChecked()
    expect(calls).toEqual([])
    await expect(page.locator('body')).not.toHaveAttribute('data-media-requested', 'yes')
    await page.reload()
    await expect(page.locator('[name=name]')).toBeEnabled()
    await expect(guide).toHaveCount(0)
    await replay.press('Enter')
    await expect(guide).toContainText(uiIn('en', 'guide.start.title'))
    await expect(guide.getByRole('button', { name: uiIn('en', 'guide.next') })).toBeFocused()
  })
}

for (const step of [1, 2, 3]) {
  test(`skip from step ${step} persists`, async ({ page }) => {
    await page.goto('/')
    for (let n = 1; n < step; n++) await page.getByRole('button', { name: ui('guide.next') }).click()
    await expect(page.getByTestId('guide')).toContainText(ui('guide.progress', { step, count: 3 }))
    await page.getByRole('button', { name: ui('guide.skip') }).click()
    await expect(page.getByRole('button', { name: ui('guide.replay') })).toBeFocused()
    await page.reload()
    await expect(page.locator('[name=name]')).toBeEnabled()
    await expect(page.getByTestId('guide')).toHaveCount(0)
  })
}

test('direct links bypass the guide', async ({ page }) => {
  for (const route of ['/demo', '/room/aaaaaaaaaaaa']) {
    await page.goto(route)
    await expect(page.getByRole('button', { name: ui(route === '/demo' ? 'demo.start' : 'entry.join') })).toBeEnabled()
    expect(new URL(page.url()).pathname).toBe(route)
    await expect(page.getByTestId('guide')).toHaveCount(0)
  }
})
