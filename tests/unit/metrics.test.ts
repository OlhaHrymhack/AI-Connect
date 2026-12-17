import { expect, it } from 'vitest'
import { metricsSnapshot, recordAi } from '../../server/services/ai/metrics'
import { createRoomStore } from '../../server/services/rooms'

it('aggregates measured latency, TTFT and billable usage without leaking across rooms', () => {
  const store = createRoomStore()
  const entry = { name: 'secret name', language: 'en' as const, consentToAi: true }
  const a = store.create(entry)!.room
  const b = store.create(entry)!.room
  const rates = { input: 2, output: 4 }
  expect(metricsSnapshot(a).costUsd).toBeNull()
  recordAi(a, { latencyMs: 100, usage: { input: 10, output: 5 }, failed: false }, rates)
  recordAi(a, { latencyMs: 200, ttftMs: 30, usage: { input: 20, output: 10 }, failed: false }, rates)
  expect(metricsSnapshot(a)).toMatchObject({
    requests: 2, errors: 0, latencyMs: 150, ttftMs: 30, inputTokens: 30, outputTokens: 15,
  })
  expect(metricsSnapshot(a).costUsd).toBeCloseTo(0.00012, 8)
  expect(JSON.stringify(metricsSnapshot(a))).not.toContain(entry.name)
  expect(metricsSnapshot(b).requests).toBe(0)
  recordAi(a, { failed: true, latencyMs: 300 }, rates)
  expect(metricsSnapshot(a)).toMatchObject({ errors: 1, latencyMs: 200, costUsd: null, requests: 3 })
  recordAi(b, { failed: false, latencyMs: 1, usage: { input: 1, output: 1 } }, {})
  expect(metricsSnapshot(b).costUsd).toBeNull()
})
