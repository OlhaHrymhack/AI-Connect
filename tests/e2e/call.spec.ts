import { expect, test, type Page } from '@playwright/test'

declare global {
  interface Window { peers: RTCPeerConnection[] }
}

async function observe(page: Page, denied = false) {
  await page.addInitScript((deny) => {
    window.peers = []
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config?: RTCConfiguration) {
        super(config)
        window.peers.push(this)
      }
    }
    if (deny) navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError') }
  }, denied)
}

async function enter(page: Page, url: string, host: boolean) {
  await page.goto(url)
  await page.getByLabel('Your Display Name').fill(host ? 'Olena' : 'John')
  await page.getByRole('button', { name: host ? 'Create room & get link' : 'Join room' }).click()
  await expect(page.getByTestId('invite-link')).toBeVisible()
}

async function playing(page: Page, kind: 'remote' | 'local') {
  const video = page.getByTestId(kind + '-video')
  await expect(video).toBeVisible()
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) =>
    !el.paused && el.videoWidth > 0 && el.currentTime > 0), { timeout: 10000 }).toBe(true)
  if (kind === 'remote') {
    await expect.poll(() => page.evaluate(async () => {
      const stats = await window.peers.at(-1)!.getStats()
      const received: string[] = []
      stats.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.packetsReceived > 0) received.push(s.kind)
      })
      return received.sort()
    })).toEqual(['audio', 'video'])
  }
}

test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map(context => context.close()))
})

test('both participants receive video and audio, and a reload replaces the peer', async ({ page, browser }) => {
  const guest = await browser.newPage()
  await observe(page)
  await observe(guest)
  await enter(page, '/', true)
  await playing(page, 'local')
  await enter(guest, page.url(), false)
  await playing(guest, 'local')
  await Promise.all([playing(page, 'remote'), playing(guest, 'remote')])
  await guest.reload()
  await expect.poll(() => page.evaluate(() => window.peers.map(p => p.connectionState)))
    .toEqual(['closed', 'connected'])
  await Promise.all([playing(page, 'remote'), playing(guest, 'remote')])
})

test('a host without camera or microphone can receive media', async ({ page, browser }) => {
  await observe(page, true)
  await enter(page, '/', true)
  const guest = await browser.newPage()
  await enter(guest, page.url(), false)
  await expect(page.getByTestId('local-video')).toHaveCount(0)
  await playing(page, 'remote')
})

test('a guest with denied permissions can receive media', async ({ page, browser }) => {
  await enter(page, '/', true)
  const guest = await browser.newPage()
  await observe(guest, true)
  await enter(guest, page.url(), false)
  await expect(guest.getByTestId('local-video')).toHaveCount(0)
  await playing(guest, 'remote')
})

test('relay-only mode keeps chat working without a TURN configuration', async ({ page, browser }) => {
  await enter(page, '/', true)
  const guest = await browser.newPage()
  await observe(guest)
  await enter(guest, page.url() + '?relay=1', false)
  await expect.poll(() => guest.evaluate(() => window.peers[0]?.getConfiguration().iceTransportPolicy)).toBe('relay')
  await guest.getByRole('textbox', { name: 'Повідомлення' }).fill('still online')
  await guest.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByTestId('message')).toHaveText(/still online/)
})
