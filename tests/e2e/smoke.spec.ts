import { expect, test } from '@playwright/test'
import { ui } from './ui'

test('the built app serves the page and health', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: ui('hero.title') })).toBeVisible()
  const health = await request.get('/api/health')
  expect(await health.json()).toMatchObject({ status: 'ok' })
})
