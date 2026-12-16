import { expect, test } from '@playwright/test'

test('the built app serves the page and health', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Video calls without language barriers.' })).toBeVisible()
  const health = await request.get('/api/health')
  expect(await health.json()).toMatchObject({ status: 'ok' })
})
