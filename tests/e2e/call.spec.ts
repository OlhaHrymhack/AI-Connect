import { expect, test, type Page } from '@playwright/test'
import { ui } from './ui'

declare global {
  interface Window {
    peers: RTCPeerConnection[]
    sockets: WebSocket[]
    captured: MediaStreamTrack[]
  }
}

async function observe(page: Page, denied = false) {
  await page.addInitScript((deny) => {
    window.peers = []
    window.sockets = []
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        window.sockets.push(this)
      }
    }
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
  await page.getByLabel(ui('entry.name')).fill(host ? 'Olena' : 'John')
  await page.getByRole('button', { name: host ? ui('home.create') : ui('entry.join') }).click()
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
  await expect(page.getByTestId('video-status')).toHaveAttribute('data-state', 'connected')
  for (const [name, kind] of [['Мікрофон', 'audio'], ['Камера', 'video']] as const) {
    const button = page.getByRole('button', { name, exact: true })
    for (const enabled of [false, true]) {
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', String(enabled))
      expect(await page.evaluate(k => window.peers[0]!.getSenders().find(s => s.track?.kind === k)?.track?.enabled, kind)).toBe(enabled)
    }
  }
  await guest.reload()
  await expect.poll(() => page.evaluate(() => window.peers.map(p => p.connectionState)))
    .toEqual(['closed', 'connected'])
  await Promise.all([playing(page, 'remote'), playing(guest, 'remote')])
  await page.evaluate(() => {
    window.captured = window.peers.at(-1)!.getSenders().map(s => s.track!)
  })
  await page.getByRole('button', { name: 'Мікрофон', exact: true }).click()
  await page.getByRole('button', { name: 'Завершити дзвінок' }).click()
  await expect(guest.getByTestId('status')).toHaveAttribute('data-status', 'disconnected')
  await expect.poll(() => page.evaluate(() => [
    ...window.captured.map(t => t.readyState), window.peers.at(-1)?.connectionState, window.sockets.at(-1)?.readyState,
  ])).toEqual(['ended', 'ended', 'closed', 3])
  await page.getByRole('button', { name: 'Повернутися до дзвінка' }).click()
  await Promise.all([playing(page, 'remote'), playing(guest, 'remote')])
  await expect(page.getByRole('button', { name: 'Мікрофон', exact: true })).toHaveAttribute('aria-pressed', 'false')
  expect(await page.evaluate(() => window.peers.at(-1)!.getSenders().find(s => s.track?.kind === 'audio')?.track?.enabled)).toBe(false)
  await page.getByRole('button', { name: 'Мікрофон', exact: true }).click()
  await page.evaluate(() => {
    const peer = window.peers.at(-1)!
    Object.defineProperty(peer, 'iceConnectionState', { value: 'failed' })
    peer.dispatchEvent(new Event('iceconnectionstatechange'))
  })
  await expect(page.getByTestId('video-status')).toHaveAttribute('data-state', 'failed')
  await page.getByRole('textbox', { name: 'Повідомлення' }).fill('chat after ICE failure')
  await page.getByRole('button', { name: ui('chat.send'), exact: true }).click()
  await expect(guest.getByTestId('message').getByText('chat after ICE failure', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Повторити відеоз’єднання' }).click()
  await expect.poll(() => guest.evaluate(() => window.peers.map(pc => pc.connectionState)))
    .toEqual(['closed', 'closed', 'connected'])
  await Promise.all([playing(page, 'remote'), playing(guest, 'remote')])
  await page.setViewportSize({ width: 375, height: 900 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await page.screenshot({ path: 'test-results/screens/controls-375.png', fullPage: true })
  await guest.screenshot({ path: 'test-results/screens/controls-desktop.png', fullPage: true })
  await page.evaluate(() => {
    window.captured = window.peers.at(-1)!.getSenders().map(s => s.track!)
  })
  await page.getByRole('link', { name: ui('app.home') }).click()
  await expect(page.getByLabel(ui('entry.name'))).toBeVisible()
  await expect.poll(() => page.evaluate(() => [
    ...window.captured.map(t => t.readyState), window.peers.at(-1)?.connectionState, window.sockets.at(-1)?.readyState,
  ])).toEqual(['ended', 'ended', 'closed', 3])
})

test('a host without camera or microphone can receive media', async ({ page, browser }) => {
  await observe(page, true)
  await enter(page, '/', true)
  const guest = await browser.newPage()
  await enter(guest, page.url(), false)
  await expect(page.getByTestId('local-video')).toHaveCount(0)
  await expect(page.getByText(/Немає доступу до камери/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Мікрофон', exact: true })).toBeDisabled()
  await playing(page, 'remote')
  await page.addInitScript(() => {
    const original = HTMLMediaElement.prototype.play
    let refused = false
    HTMLMediaElement.prototype.play = function () {
      if (!refused && !this.muted) {
        refused = true
        return Promise.reject(new DOMException('Blocked', 'NotAllowedError'))
      }
      return original.call(this)
    }
  })
  await page.reload()
  await page.getByRole('button', { name: 'Відтворити зі звуком' }).click()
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
  await guest.getByRole('button', { name: ui('chat.send') }).click()
  await expect(page.getByTestId('message')).toHaveText(/still online/)
})

test('manual retry after a 4001 timeout reacquires the microphone and camera', async ({ page }) => {
  await observe(page)
  await page.addInitScript(() => {
    const send = WebSocket.prototype.send
    let attempts = 0
    WebSocket.prototype.send = function (data) {
      if (typeof data === 'string' && data.includes('"auth"') && ++attempts === 2) {
        return this.close(4001, 'auth timeout')
      }
      send.call(this, data)
    }
  })
  await page.goto('/')
  await page.getByLabel(ui('entry.name')).fill('Olena')
  await page.getByRole('button', { name: ui('home.create') }).click()
  await playing(page, 'local')
  await page.getByRole('button', { name: 'Камера', exact: true }).click()
  await page.getByRole('button', { name: 'Завершити дзвінок' }).click()
  await page.getByRole('button', { name: 'Повернутися до дзвінка' }).click()
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'error')
  await page.getByRole('button', { name: 'Спробувати ще раз' }).click()
  await expect(page.getByTestId('status')).toHaveAttribute('data-status', 'waiting')
  await playing(page, 'local')
  await expect(page.getByRole('button', { name: 'Камера', exact: true })).toHaveAttribute('aria-pressed', 'false')
  expect(await page.getByTestId('local-video').evaluate((video: HTMLVideoElement) =>
    (video.srcObject as MediaStream).getTracks().map(t => t.kind).sort())).toEqual(['audio', 'video'])
})
