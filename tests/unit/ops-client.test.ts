import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpsSnapshotSchema, type OpsSnapshot } from '../../shared/contracts/ops'
import { createOpsClient, type OpsState } from '../../src/features/ops/controller'
import { buildSnapshot } from '../../server/services/ops/snapshot'
import { createTelemetry } from '../../server/services/ops/telemetry'

afterEach(() => vi.restoreAllMocks())

const TOKEN = 'client-side-ops-token-0123456789'
const snapshot = (rooms = 1): OpsSnapshot => ({
  at: 1_000,
  health: { uptimeSec: 5, rooms, sockets: 2, heapMb: 40.5, eventLoopLagMs: 0.4, aiGlobal: { hourUsed: 1, hourLimit: 120, dayUsed: 2, dayLimit: 600 } },
  ai: {
    breaker: 'closed',
    summary: { windowMs: 60_000, requests: 2, errors: 0, rejected: 0, p50Ms: 120, p95Ms: 300 },
    events: [{ ts: 1, traceId: 'a'.repeat(32), op: 'translate', roomHash: 'abcdef012345', outcome: 'ok', latencyMs: 120, inputTokens: 4, outputTokens: 2 }],
  },
  samples: [{ ts: 1, rooms, sockets: 2, heapMb: 40, rssMb: 90, lagMs: 0.2 }],
  rooms: [{ roomHash: 'abcdef012345', messages: 3, maxMessages: 100, participants: 2, ttlSec: 3000 }],
})
const frame = (data: unknown) => `event: snapshot\ndata: ${JSON.stringify(data)}\n\n`

/** A response whose body is the given chunks; `open` keeps the stream from ending. */
function streamResponse(chunks: string[], open = false, status = 200) {
  const encoder = new TextEncoder()
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
      for (const chunk of chunks) c.enqueue(encoder.encode(chunk))
      if (!open) c.close()
    },
  })
  return { response: new Response(status === 200 ? body : null, { status }), push: (text: string) => controller.enqueue(encoder.encode(text)), end: () => controller.close() }
}

function setup(responses: Array<ReturnType<typeof streamResponse> | Error>) {
  const states: OpsState[] = []
  const calls: Array<{ url: string, init: RequestInit }> = []
  const fetchFake = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const next = responses.shift()
    if (next instanceof Error) throw next
    if (!next) throw new Error('unexpected request')
    return next.response
  })
  const client = createOpsClient({ fetch: fetchFake as unknown as typeof fetch, onChange: state => states.push({ ...state }) })
  const last = () => states.at(-1)!
  return { client, calls, states, last, fetchFake }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 10))

describe('ops stream client', () => {
  it('connects with the token in a header only, and shows the first snapshot', async () => {
    const { client, calls, last, states } = setup([streamResponse([frame(snapshot())], true)])
    const done = client.connect(TOKEN)
    await settle()
    expect(states[0]).toMatchObject({ status: 'connecting', snapshot: null })
    expect(last()).toMatchObject({ status: 'live', snapshot: { health: { rooms: 1 } } })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('/api/ops/stream') // no query string, so no token in the URL or the history
    expect(calls[0]!.init.headers).toEqual({ 'x-ops-token': TOKEN })
    expect(calls[0]!.init).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'error' })
    expect(JSON.stringify(states)).not.toContain(TOKEN)
    client.disconnect()
    await done
  })

  it('puts together a snapshot that arrives in pieces, and keeps the latest', async () => {
    const text = frame(snapshot(1)) + frame(snapshot(7))
    const { client, last } = setup([streamResponse([text.slice(0, 20), text.slice(20, 90), text.slice(90)], true)])
    const done = client.connect(TOKEN)
    await settle()
    expect(last().snapshot!.health.rooms).toBe(7)
    client.disconnect()
    await done
  })

  it('copes with CRLF line ends split across chunks and with data: written without a space', async () => {
    const wire = `event: snapshot\r\ndata:${JSON.stringify(snapshot(9))}\r\n\r\n`
    const cut = wire.indexOf('\r\n\r\n') + 1 // between the CR and the LF of the first line end after the data
    const { client, last } = setup([streamResponse([wire.slice(0, cut), wire.slice(cut)], true)])
    const done = client.connect(TOKEN)
    await settle()
    expect(last().snapshot!.health.rooms).toBe(9)
    client.disconnect()
    await done
  })

  it('maps the status codes: 401 not allowed, 404 switched off, 429 busy, others an error, with no data shown', async () => {
    for (const [status, expected] of [[401, 'unauthorized'], [404, 'unavailable'], [429, 'busy'], [500, 'error'], [503, 'error']] as const) {
      const { client, last, calls } = setup([streamResponse([], false, status)])
      await client.connect(TOKEN)
      expect(last(), String(status)).toEqual({ status: expected, snapshot: null })
      expect(calls).toHaveLength(1) // no retry loop
    }
  })

  it('reports a network failure and does not retry', async () => {
    const { client, last, calls } = setup([new TypeError('network')])
    await client.connect(TOKEN)
    expect(last()).toEqual({ status: 'error', snapshot: null })
    await settle()
    expect(calls).toHaveLength(1)
  })

  it('disconnect aborts the request, clears the data and makes no further requests', async () => {
    const { client, last, calls, fetchFake } = setup([streamResponse([frame(snapshot())], true)])
    const done = client.connect(TOKEN)
    await settle()
    expect(last().status).toBe('live')
    const signal = (calls[0]!.init.signal as AbortSignal)
    expect(signal.aborted).toBe(false)
    client.disconnect()
    await done
    expect(signal.aborted).toBe(true)
    expect(last()).toEqual({ status: 'idle', snapshot: null })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(fetchFake).toHaveBeenCalledTimes(1)
  })

  it('a stream that ends by itself is an error, not a silent reconnect', async () => {
    const { client, last, fetchFake } = setup([streamResponse([frame(snapshot())], false)])
    await client.connect(TOKEN)
    expect(last().status).toBe('error')
    await settle()
    expect(fetchFake).toHaveBeenCalledTimes(1)
  })

  it('refuses a malformed or oversized message instead of showing it', async () => {
    for (const chunk of [frame({ nope: true }), 'event: snapshot\ndata: {broken\n\n', `event: snapshot\ndata: ${'x'.repeat(2_000_000)}`]) {
      const { client, last } = setup([streamResponse([chunk], true)])
      await client.connect(TOKEN)
      expect(last()).toEqual({ status: 'error', snapshot: null })
    }
  })

  it('a second connect closes the first one', async () => {
    const { client, calls, last } = setup([streamResponse([frame(snapshot(1))], true), streamResponse([frame(snapshot(2))], true)])
    const first = client.connect(TOKEN)
    await settle()
    const second = client.connect(TOKEN)
    await settle()
    expect((calls[0]!.init.signal as AbortSignal).aborted).toBe(true)
    expect(last().snapshot!.health.rooms).toBe(2)
    client.disconnect()
    await Promise.all([first, second])
  })

  it('never touches browser storage, and the token is not kept after disconnecting', async () => {
    const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() }
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('sessionStorage', storage)
    const { client, states } = setup([streamResponse([frame(snapshot())], true)])
    const done = client.connect(TOKEN)
    await settle()
    client.disconnect()
    await done
    expect(storage.getItem).not.toHaveBeenCalled()
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(JSON.stringify(states)).not.toContain(TOKEN)
    vi.unstubAllGlobals()
  })
})

describe('snapshot contract', () => {
  it('accepts exactly what the server builds', () => {
    const telemetry = createTelemetry({ log: () => {} })
    telemetry.record({ op: 'translate', roomId: 'abcdefghijkl', outcome: 'ok', latencyMs: 12, usage: { input: 3, output: 4 } })
    telemetry.record({ op: 'assistant', roomId: 'abcdefghijkl', outcome: 'rejected', latencyMs: 0, reason: 'breaker' })
    telemetry.sample({ rooms: 1, sockets: 2, heapMb: 40, rssMb: 90, lagMs: 0.3 })
    const built = buildSnapshot({
      telemetry, breaker: 'half-open', maxMessages: 100,
      stats: { uptimeSec: 3.121782417, rooms: 1, sockets: 2, heapMb: 23.04521942138672, eventLoopLagMs: 0.3, aiGlobal: { hourUsed: 1, hourLimit: 120, dayUsed: 1, dayLimit: 600 } },
      rooms: [{ id: 'abcdefghijkl', messages: 4, participants: 2, expiresAt: Date.now() + 60_000 }],
    })
    expect(OpsSnapshotSchema.safeParse(JSON.parse(JSON.stringify(built))).success).toBe(true)
  })
})

describe('the ops page is safe by construction', () => {
  const ROOT = resolve(__dirname, '../..')
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? files(full) : [full]
  })

  it('the project has no v-html and no raw HTML insertion', () => {
    for (const file of [...files(join(ROOT, 'app')), ...files(join(ROOT, 'src'))].filter(f => /\.(vue|ts)$/.test(f)))
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/v-html|innerHTML|insertAdjacentHTML/)
  })

  it('the page and its client keep the token out of storage, the URL and the console', () => {
    for (const file of ['app/pages/ops.vue', 'src/features/ops/controller.ts']) {
      const source = readFileSync(join(ROOT, file), 'utf8')
      expect(source, file).not.toMatch(/localStorage|sessionStorage|document\.cookie|URLSearchParams|history\.|console\./)
      expect(source, file).not.toMatch(/location\.(search|hash|href)\s*=/)
    }
  })
})
