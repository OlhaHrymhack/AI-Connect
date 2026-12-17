import type { Room } from '../rooms'
import type { Metrics } from '../../../shared/contracts/ws'

interface Usage { input: number, output: number }
interface Rates { input?: number, output?: number }
export interface Measurement {
  latencyMs: number
  ttftMs?: number | null
  usage?: Usage
  failed: boolean
  cancelled?: boolean
  /** Which operation measured this (for telemetry; defaults to translate). */
  op?: 'translate' | 'assistant'
  /** The provider answered even though the result was unusable (for example truncated). */
  reachable?: boolean
}

interface Totals {
  requests: number
  errors: number
  cancelled: number
  latency: number
  first: number
  streams: number
  input: number
  output: number
  missing: number
  cost: number | null
}

// Room identity bounds retention and prevents reusing counters across room IDs.
const totals = new WeakMap<Room, Totals>()
const empty = (): Totals => ({
  requests: 0, errors: 0, cancelled: 0, latency: 0, first: 0, streams: 0, input: 0, output: 0, missing: 0, cost: 0,
})

export function tokens(raw?: { input_tokens: number, output_tokens: number } | null): Usage | undefined {
  if (!raw || ![raw.input_tokens, raw.output_tokens].every(n => Number.isSafeInteger(n) && n >= 0)) return
  return { input: raw.input_tokens, output: raw.output_tokens }
}

export function price(usage: Usage | undefined, rates: Rates) {
  if (!usage || rates.input == null || rates.output == null) return null
  const cost = (usage.input * rates.input + usage.output * rates.output) / 1_000_000
  return Number.isFinite(cost) && cost >= 0 ? cost : null
}

export function recordAi(room: Room, m: Measurement, rates: Rates) {
  const t = totals.get(room) ?? empty()
  t.requests++
  if (m.cancelled) t.cancelled++
  else if (m.failed) t.errors++
  t.latency += m.latencyMs
  if (m.ttftMs != null) {
    t.first += m.ttftMs
    t.streams++
  }
  if (m.usage) {
    t.input += m.usage.input
    t.output += m.usage.output
  }
  else t.missing++
  const cost = price(m.usage, rates)
  t.cost = t.cost == null || cost == null ? null : t.cost + cost
  totals.set(room, t)
}

export function metricsSnapshot(room: Room): Metrics {
  const t = totals.get(room) ?? empty()
  return {
    requests: t.requests, errors: t.errors, cancelled: t.cancelled, missing: t.missing,
    latencyMs: t.requests ? Math.round(t.latency / t.requests) : null,
    ttftMs: t.streams ? Math.round(t.first / t.streams) : null,
    inputTokens: t.input, outputTokens: t.output, costUsd: t.requests ? t.cost : null,
  }
}
