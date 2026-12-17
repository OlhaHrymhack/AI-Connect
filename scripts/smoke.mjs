import { chromium, expect } from '@playwright/test'
import { cli, origin } from './healthcheck.mjs'

// Two isolated participants, no consent and no access to physical devices.
export async function smoke(url) {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream'] })
  const errors = []
  try {
    async function enter(host, link) {
      const page = await browser.newPage({ permissions: [], locale: 'en-US' })
      page.setDefaultTimeout(6000)
      page.setDefaultNavigationTimeout(15000)
      page.on('pageerror', () => errors.push('page'))
      page.on('console', msg => { if (msg.type() === 'error') errors.push('console') })
      await page.goto(link, { timeout: 15000 })
      if (new URL(page.url()).origin !== url) throw new Error('Unexpected redirect')
      await page.getByLabel('Your Display Name').fill(host ? 'Smoke A' : 'Smoke B')
      await page.getByRole('button', { name: host ? 'Create room & get link' : 'Join room' }).click()
      await expect(page.getByTestId('status')).toHaveAttribute('data-status', host ? 'waiting' : 'connected')
      return page
    }
    const host = await enter(true, url)
    const guest = await enter(false, host.url())
    await host.getByRole('textbox', { name: 'Message' }).fill('smoke')
    await host.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(guest.getByTestId('message')).toContainText('smoke')
    if (errors.length) throw new Error('Browser errors')
  }
  finally {
    await browser.close()
  }
}

cli(import.meta.url, () => smoke(origin(process.env.APP_URL)))
