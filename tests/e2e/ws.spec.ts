import { request as httpRequest } from 'node:http'
import { expect, test, type Page } from '@playwright/test'

function upgradeStatus(url: string, origin?: string, host?: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, {
      headers: {
        'connection': 'Upgrade',
        'upgrade': 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        ...(origin ? { origin } : {}),
        ...(host ? { host } : {}),
      },
    })
    request.on('upgrade', (response, socket) => {
      socket.destroy()
      resolve(response.statusCode!)
    })
    request.on('response', response => resolve(response.statusCode!))
    request.on('error', reject)
    request.end()
  })
}

test('the upgrade is refused for a missing or foreign origin', async ({ baseURL }) => {
  expect(await upgradeStatus(`${baseURL}/ws`)).toBe(403)
  expect(await upgradeStatus(`${baseURL}/ws`, 'https://evil.example')).toBe(403)
  expect(await upgradeStatus(`${baseURL}/ws`, baseURL)).toBe(101)
})

test('no other path can be upgraded', async ({ baseURL }) => {
  for (const path of ['/', '/api/health', '/anything', '/room/aaaaaaaaaaaa', '/ws/extra']) {
    expect(await upgradeStatus(`${baseURL}${path}`, baseURL), path).not.toBe(101)
  }
})

test('a crafted Host header cannot skip the checks', async ({ baseURL }) => {
  for (const host of ['a\\b', 'a\\ws', 'a/b', 'a?b', 'a#b']) {
    for (const origin of [undefined, 'https://evil.example']) {
      expect(await upgradeStatus(`${baseURL}/ws`, origin, host), `${host} ${origin}`).not.toBe(101)
    }
  }
})

const newRoom = (page: Page) => page.evaluate(async () => {
  const response = await fetch('/api/rooms', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Olena', language: 'uk' }),
  })
  return await response.json() as { roomId: string, token: string }
})

/** Authenticates in the browser, sends the frames and collects what comes back. */
const talk = (page: Page, access: { roomId: string, token: string }, frames: string[]) => page.evaluate(
  ({ access, frames }) => new Promise<{ types: string[], code: number | null }>((resolve) => {
    const socket = new WebSocket(`ws://${location.host}/ws`)
    const types: string[] = []
    const done = (code: number | null) => resolve({ types, code })
    socket.onopen = () => socket.send(JSON.stringify({ type: 'auth', ...access }))
    socket.onmessage = (event) => {
      const { type } = JSON.parse(event.data)
      types.push(type)
      if (type === 'room:joined') frames.forEach(frame => socket.send(frame))
      if (type === 'chat:message') done(null)
    }
    socket.onclose = event => done(event.code)
  }),
  { access, frames },
)

test('a real socket authenticates, chats and refuses an oversized frame', async ({ page }) => {
  await page.goto('/')
  const access = await newRoom(page)
  const message = JSON.stringify({ type: 'chat:send', clientMessageId: '1', text: 'hi' })

  expect(await talk(page, access, [message])).toEqual({ types: ['room:joined', 'chat:message'], code: null })
  expect(await talk(page, access, ['x'.repeat(70_000)])).toEqual({ types: ['room:joined'], code: 1009 })
  expect(await talk(page, { ...access, token: 'wrong' }, [])).toEqual({ types: [], code: 4001 })
})
