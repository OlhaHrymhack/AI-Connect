import { expect, test } from '@playwright/test'

// The default test server runs without NUXT_OPS_ENABLED: the page must say it is unavailable and show nothing.
test('with ops switched off the page says unavailable and shows no data, whatever the token', async ({ page }) => {
  await page.goto('/ops')
  await page.getByTestId('ops-token').fill('e2e-ops-token-0123456789')
  await page.getByTestId('ops-connect').click()
  await expect(page.getByTestId('ops-state')).toHaveAttribute('data-status', 'unavailable')
  await expect(page.getByTestId('ops-health')).toHaveCount(0)
  expect(page.url()).toMatch(/\/ops$/)
})
