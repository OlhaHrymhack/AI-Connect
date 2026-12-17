// Proves the two server capabilities the product relies on, in a node-server build.
import { expect, test } from '@playwright/test'

const SPIKE = 'http://127.0.0.1:4311'

// Node's WebSocket accepts headers as a second argument; the DOM typing does not list it.
const NodeWebSocket = WebSocket as unknown as new (url: string, init: { headers: Record<string, string> }) => WebSocket

const connect = (origin: string) => new Promise<'open' | 'rejected'>((resolve) => {
  const ws = new NodeWebSocket(`${SPIKE.replace('http', 'ws')}/ws`, { headers: { origin } })
  ws.addEventListener('message', () => {
    ws.close()
    resolve('open')
  })
  ws.addEventListener('error', () => resolve('rejected'))
})

test('websocket upgrade is filtered by Origin', async () => {
  expect(await connect('https://evil.example')).toBe('rejected')
  expect(await connect('https://allowed.example')).toBe('open')
})

test('closing an SSE client is visible to the server', async () => {
  const closed = async () => ((await (await fetch(`${SPIKE}/status`)).json()) as { closed: number }).closed
  const before = await closed()
  const abort = new AbortController()
  const response = await fetch(`${SPIKE}/sse`, { signal: abort.signal })
  await response.body!.getReader().read()
  abort.abort()
  await expect.poll(closed).toBe(before + 1)
})
