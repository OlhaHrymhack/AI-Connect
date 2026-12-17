import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAiBudget } from '../../server/services/ai/budget'
import { createAi } from '../../server/services/ai/openai'
import { skipReason } from '../../server/services/ai/rules'
import { streamSuggestion } from '../../server/services/ai/assistant'
import { createTranslator } from '../../server/services/ai/translate'
import { createRoomStore } from '../../server/services/rooms'
import { createBreaker } from '../../server/services/ops/breaker'
import { opsAccess } from '../../server/services/ops/access'
import { createTelemetry } from '../../server/services/ops/telemetry'
import { healthPayload } from '../../server/utils/health'

afterEach(() => vi.restoreAllMocks())

const ROOM = 'abcdefghijklmnop'
const ctx = { roomId: ROOM, participantId: 'p1', signal: new AbortController().signal }

describe('telemetry ring buffer', () => {
  it('never keeps more events than its capacity and keeps the newest', () => {
    const t = createTelemetry({ capacity: 500, log: () => {} })
    for (let i = 0; i < 1700; i++) t.record({ op: 'translate', roomId: ROOM, outcome: 'ok', latencyMs: i })
    const events = t.events()
    expect(events).toHaveLength(500)
    expect(events.at(-1)!.latencyMs).toBe(1699)
    expect(events[0]!.latencyMs).toBe(1200)
  })

  it('keeps a bounded number of state samples', () => {
    const t = createTelemetry({ samples: 360, log: () => {} })
    for (let i = 0; i < 1000; i++) t.sample({ rooms: i, sockets: 0, heapMb: 1, rssMb: 1, lagMs: 0 })
    expect(t.samples()).toHaveLength(360)
    expect(t.samples().at(-1)!.rooms).toBe(999)
  })

  it('summarises the last minute: rate, errors and latency percentiles', () => {
    let now = 1_000_000
    const t = createTelemetry({ now: () => now, log: () => {} })
    t.record({ op: 'translate', roomId: ROOM, outcome: 'ok', latencyMs: 10 })
    now += 70_000 // out of the window
    for (const latencyMs of [100, 200, 300, 400]) t.record({ op: 'translate', roomId: ROOM, outcome: 'ok', latencyMs })
    t.record({ op: 'assistant', roomId: ROOM, outcome: 'error', latencyMs: 1000 })
    const s = t.summary(60_000)
    expect(s).toMatchObject({ requests: 5, errors: 1, p50Ms: 300, p95Ms: 1000 })
    expect(createTelemetry({ log: () => {} }).summary(60_000)).toMatchObject({ requests: 0, errors: 0, p50Ms: null, p95Ms: null })
  })

  it('gives every request its own traceId and logs one JSON line per request', () => {
    const lines: string[] = []
    const t = createTelemetry({ log: line => lines.push(line) })
    const a = t.record({ op: 'translate', roomId: ROOM, outcome: 'ok', latencyMs: 5, usage: { input: 3, output: 4 } })
    const b = t.record({ op: 'assistant', roomId: ROOM, outcome: 'rejected', latencyMs: 0 })
    expect(a.traceId).toMatch(/^[0-9a-f]{32}$/)
    expect(b.traceId).not.toBe(a.traceId)
    expect(lines).toHaveLength(2)
    // Exactly these fields: the e2e log test and the Grafana collector rely on them (no text, no full ids).
    expect(Object.keys(JSON.parse(lines[0]!)).sort()).toEqual(['event', 'inputTokens', 'latencyMs', 'level', 'op', 'outcome', 'outputTokens', 'roomHash', 'traceId', 'ts'])
    expect(JSON.parse(lines[0]!)).toMatchObject({
      event: 'ai.request', traceId: a.traceId, op: 'translate', outcome: 'ok', latencyMs: 5, inputTokens: 3, outputTokens: 4,
    })
  })

  it('never exposes message text, secrets or the full room id', () => {
    const lines: string[] = []
    const t = createTelemetry({ log: line => lines.push(line) })
    // Extra fields that a careless caller might pass must be dropped.
    t.record({
      op: 'translate', roomId: ROOM, outcome: 'ok', latencyMs: 1,
      text: 'private message text', token: 'secret-token', apiKey: 'sk-secret',
    } as never)
    const out = JSON.stringify({ lines, events: t.events(), summary: t.summary(60_000) })
    for (const forbidden of ['private message text', 'secret-token', 'sk-secret', ROOM]) expect(out).not.toContain(forbidden)
    expect(t.events()[0]!.roomHash).toBe(t.hash(ROOM))
    expect(t.hash(ROOM)).toMatch(/^[0-9a-f]{12}$/)
    expect(t.hash(ROOM)).toBe(t.hash(ROOM))
    expect(createTelemetry({ log: () => {} }).hash(ROOM)).not.toBe(t.hash(ROOM)) // per-process salt
  })

  it('stays cheap under load: thousands of events do not grow memory or block the loop', () => {
    const t = createTelemetry({ log: () => {} })
    const before = process.memoryUsage().heapUsed
    const started = performance.now()
    for (let i = 0; i < 20_000; i++) {
      t.record({ op: 'translate', roomId: ROOM, outcome: i % 7 ? 'ok' : 'error', latencyMs: i % 900, usage: { input: 1, output: 1 } })
      if (i % 100 === 0) t.sample({ rooms: 1, sockets: 2, heapMb: 3, rssMb: 4, lagMs: 0 })
    }
    const elapsed = performance.now() - started
    const grown = (process.memoryUsage().heapUsed - before) / 1024 / 1024
    expect(t.events()).toHaveLength(500)
    expect(t.samples().length).toBeLessThanOrEqual(360)
    expect(elapsed).toBeLessThan(1500)
    expect(grown).toBeLessThan(25)
  })
})

describe('circuit breaker', () => {
  it('opens after a run of failures, refuses calls, then probes after the cooldown', () => {
    let now = 0
    const b = createBreaker({ threshold: 3, cooldownMs: 30_000, now: () => now })
    expect(b.state()).toBe('closed')
    b.failure(); b.failure()
    expect(b.allow()).toBe(true)
    b.failure()
    expect(b.state()).toBe('open')
    expect(b.allow()).toBe(false)
    now += 29_999
    expect(b.allow()).toBe(false)
    now += 1
    expect(b.allow()).toBe(true) // one probe
    expect(b.state()).toBe('half-open')
    expect(b.allow()).toBe(false) // only one probe at a time
    b.success()
    expect(b.state()).toBe('closed')
    expect(b.allow()).toBe(true)
  })

  it('a failed probe reopens it for a full cooldown; a success resets the failure run', () => {
    let now = 0
    const b = createBreaker({ threshold: 2, cooldownMs: 1000, now: () => now })
    b.failure(); b.success(); b.failure()
    expect(b.state()).toBe('closed') // the run was broken
    b.failure()
    expect(b.state()).toBe('open')
    now += 1000
    expect(b.allow()).toBe(true)
    b.failure()
    expect(b.state()).toBe('open')
    now += 999
    expect(b.allow()).toBe(false)
  })
})

describe('cheap rules before the model', () => {
  it('skips empty text', () => {
    expect(skipReason('', 'en')).toBe('empty')
    expect(skipReason('   \n ', 'uk')).toBe('empty')
    expect(skipReason('👍', 'en')).toBe('empty') // no letters at all
  })

  it('skips text that is already in the recipient language, and only then', () => {
    expect(skipReason('Привіт, як справи? Їду до Києва', 'uk')).toBe('same_language')
    expect(skipReason('Hello, how are you? I am in Kyiv', 'en')).toBe('same_language')
    // The other direction, mixed scripts and unsure cases go to the model.
    expect(skipReason('Hello, how are you?', 'uk')).toBeNull()
    expect(skipReason('Привіт, як справи?', 'en')).toBeNull()
    expect(skipReason('Привіт, how are you?', 'uk')).toBeNull()
    expect(skipReason('Привет, как дела? Это ещё ёлка', 'uk')).toBeNull() // Russian is not Ukrainian
    expect(skipReason('Ich bin müde und gehe jetzt', 'en')).toBeNull()
    expect(skipReason('Hola, como estas amigo', 'en')).toBeNull()
    // Words that other languages share must not be taken for English.
    for (const text of ['No tengo dinero', 'Io sono in casa', 'Dit is goed', 'Ya do tebe', 'Nie, to nie jest dobre', 'I am not it'])
      expect(skipReason(text, 'en'), text).toBeNull()
  })

  it('does not call the model, take budget or move the breaker for skipped text', async () => {
    const create = vi.fn()
    const ai = createAi({ openaiApiKey: 'fake-test-key', openaiBaseUrl: 'http://127.0.0.1:4399/v1', openaiModel: '', aiGlobalPerHour: 5, aiGlobalPerDay: 5 })
    Object.assign(ai, { client: { responses: { create } } })
    const take = vi.spyOn(ai.budget, 'take')
    const translate = createTranslator(ai)
    expect(await translate({ ...ctx, text: ' ', target: 'en' })).toEqual({ status: 'skipped', reason: 'same_language' })
    expect(await translate({ ...ctx, text: 'Hello, how are you today?', target: 'en' })).toEqual({ status: 'skipped', reason: 'same_language' })
    expect(create).not.toHaveBeenCalled()
    expect(take).not.toHaveBeenCalled()
    expect(ai.breaker.state()).toBe('closed')
  })
})

describe('AI gateway', () => {
  const make = (create: ReturnType<typeof vi.fn>, telemetry = createTelemetry({ log: () => {} })) => {
    const ai = createAi({ openaiApiKey: 'fake-test-key', openaiBaseUrl: 'http://127.0.0.1:4399/v1', openaiModel: '', aiGlobalPerHour: 100, aiGlobalPerDay: 100 }, undefined, { telemetry })
    Object.assign(ai, { client: { responses: { create } } })
    return { ai, telemetry, translate: createTranslator(ai) }
  }
  const upstreamDown = vi.fn().mockRejectedValue(new Error('boom'))

  it('opens the breaker after repeated upstream failures and stops calling the model', async () => {
    upstreamDown.mockClear()
    const { ai, translate } = make(upstreamDown)
    for (let i = 0; i < 5; i++) expect(await translate({ ...ctx, participantId: `p${i}`, text: 'Привіт, як справи?', target: 'en' })).toMatchObject({ reason: 'upstream' })
    expect(ai.breaker.state()).toBe('open')
    const calls = upstreamDown.mock.calls.length
    const take = vi.spyOn(ai.budget, 'take')
    expect(await translate({ ...ctx, text: 'Привіт, як справи?', target: 'en' })).toEqual({ status: 'failed', reason: 'unavailable' })
    expect(upstreamDown.mock.calls.length).toBe(calls) // no model call while open
    expect(take).not.toHaveBeenCalled() // and no budget spent
  })

  it('records every measured request with a trace and keeps a rejected one visible', async () => {
    const ok = vi.fn().mockResolvedValue({
      status: 'completed', output_text: JSON.stringify({ translatedText: 'Hi', detectedLanguage: 'uk' }), usage: { input_tokens: 4, output_tokens: 2 },
    })
    const { ai, telemetry, translate } = make(ok)
    await translate({ ...ctx, text: 'Привіт, друже мій', target: 'en' })
    ai.reject(ROOM, 'assistant', 'breaker')
    const [first, second] = telemetry.events()
    expect(first).toMatchObject({ op: 'translate', outcome: 'ok', inputTokens: 4, outputTokens: 2 })
    expect(second).toMatchObject({ op: 'assistant', outcome: 'rejected' })
    expect(ai.breaker.state()).toBe('closed')
  })

  it('a cancelled request does not count against the breaker', async () => {
    const { ai } = make(vi.fn())
    for (let i = 0; i < 10; i++) ai.measure(ROOM, { failed: true, cancelled: true, latencyMs: 1, op: 'assistant' })
    expect(ai.breaker.state()).toBe('closed')
  })

  it('keeps the existing ADR-011 limits unchanged', () => {
    const budget = createAiBudget(2, 3)
    expect([budget.take('r', 'a'), budget.take('r', 'b'), budget.take('r', 'c')]).toEqual([true, true, false])
  })

  it('reports global budget use for the health check', () => {
    let now = 0
    const budget = createAiBudget(5, 9, () => now)
    budget.take('r', 'a'); budget.take('r', 'b')
    expect(budget.usage()).toEqual({ hourUsed: 2, hourLimit: 5, dayUsed: 2, dayLimit: 9 })
    now += 3_600_001
    expect(budget.usage()).toEqual({ hourUsed: 0, hourLimit: 5, dayUsed: 2, dayLimit: 9 })
  })
})

describe('ops access', () => {
  const token = 'a-long-enough-ops-token-123'
  const on = { opsEnabled: 'true', opsToken: token }

  it('is off (404) unless enabled with a real token, even for the right token', () => {
    for (const config of [{}, { opsEnabled: '', opsToken: token }, { opsEnabled: 'false', opsToken: token }, { opsEnabled: 'true', opsToken: '' }, { opsEnabled: 'true', opsToken: 'short' }])
      expect(opsAccess(config, { 'x-ops-token': token })).toBe('off')
  })

  it('answers 401 without a token or with a wrong one', () => {
    expect(opsAccess(on, {})).toBe('unauthorized')
    expect(opsAccess(on, { 'x-ops-token': 'wrong' })).toBe('unauthorized')
    expect(opsAccess(on, { 'x-ops-token': token + 'x' })).toBe('unauthorized')
    expect(opsAccess(on, { authorization: 'Bearer nope' })).toBe('unauthorized')
  })

  it('accepts the token only from a header, never from the URL', () => {
    expect(opsAccess(on, { 'x-ops-token': token })).toBe('ok')
    expect(opsAccess(on, { authorization: `Bearer ${token}` })).toBe('ok')
    expect(opsAccess(on, { url: `/api/ops/snapshot?token=${token}` } as never)).toBe('unauthorized')
  })
})

describe('health payload', () => {
  it('keeps status and commit and adds bounded runtime numbers', () => {
    const stats = { uptimeSec: 12.7, rooms: 2, sockets: 3, heapMb: 41.26, eventLoopLagMs: 1.234, aiGlobal: { hourUsed: 1, hourLimit: 120, dayUsed: 1, dayLimit: 600 } }
    expect(healthPayload({ RENDER_GIT_COMMIT: 'abc' }, stats)).toEqual({
      status: 'ok', commit: 'abc', uptimeSec: 12, rooms: 2, sockets: 3, heapMb: 41.3, eventLoopLagMs: 1.2,
      aiGlobal: { hourUsed: 1, hourLimit: 120, dayUsed: 1, dayLimit: 600 },
    })
    expect(healthPayload({})).toEqual({ status: 'ok', commit: 'unknown' })
  })

  it('contains nothing that could identify a room, a person or a secret', () => {
    const stats = { uptimeSec: 1, rooms: 1, sockets: 1, heapMb: 1, eventLoopLagMs: 0, aiGlobal: { hourUsed: 0, hourLimit: 1, dayUsed: 0, dayLimit: 1 } }
    expect(Object.keys(healthPayload({}, stats)).sort()).toEqual(['aiGlobal', 'commit', 'eventLoopLagMs', 'heapMb', 'rooms', 'sockets', 'status', 'uptimeSec'])
  })
})

describe('Copilot and the breaker', () => {
  it('a cut-off or empty draft means the provider answered: it does not open the breaker', async () => {
    const store = createRoomStore()
    const { room, participant } = store.create({ name: 'A', language: 'en', consentToAi: true })!
    const incomplete = { type: 'response.incomplete', response: { usage: { input_tokens: 1, output_tokens: 1 } } }
    const create = vi.fn().mockImplementation(async () => (async function* () { yield incomplete })())
    const ai = createAi({ openaiApiKey: 'fake-test-key', openaiBaseUrl: 'http://127.0.0.1:4399/v1', openaiModel: '', aiGlobalPerHour: 100, aiGlobalPerDay: 100 })
    Object.assign(ai, { client: { responses: { create } } })
    for (let i = 0; i < 8; i++) await streamSuggestion(ai, room, participant, 'topic', new AbortController().signal, () => {})
    expect(create).toHaveBeenCalledTimes(8)
    expect(ai.breaker.state()).toBe('closed')
    // A real failure still counts.
    create.mockRejectedValue(new Error('down'))
    for (let i = 0; i < 5; i++) await streamSuggestion(ai, room, participant, 'topic', new AbortController().signal, () => {})
    expect(ai.breaker.state()).toBe('open')
  })
})
