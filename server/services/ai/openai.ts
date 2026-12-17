import OpenAI from 'openai'
import { price, type Measurement } from './metrics'
import { createAiBudget } from './budget'
import { createBreaker } from '../ops/breaker'
import type { AiOp, Telemetry } from '../ops/telemetry'

interface Config {
  priceInputPerMtok?: string | number
  priceOutputPerMtok?: string | number
  openaiApiKey: string
  openaiBaseUrl: string
  openaiModel: string
  aiGlobalPerHour: number | string
  aiGlobalPerDay: number | string
}

function rate(value: string | number | undefined) {
  if (value == null || String(value).trim() === '') return
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

interface Extras { telemetry?: Telemetry, breaker?: ReturnType<typeof createBreaker> }

export function createAi(config: Config, record?: (id: string, m: Measurement, rates: { input?: number, output?: number }) => void, extras: Extras = {}) {
  const breaker = extras.breaker ?? createBreaker()
  const { telemetry } = extras
  const rates = { input: rate(config.priceInputPerMtok), output: rate(config.priceOutputPerMtok) }
  const budget = createAiBudget(Number(config.aiGlobalPerHour), Number(config.aiGlobalPerDay))
  const model = config.openaiModel || 'gpt-5.4-nano'
  // Restrict custom endpoints to the local machine.
  const baseURL = config.openaiBaseUrl || 'https://api.openai.com/v1'
  const allowed = baseURL === 'https://api.openai.com/v1'
    || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(baseURL)
  const client = allowed && config.openaiApiKey ? new OpenAI({
    apiKey: config.openaiApiKey,
    logLevel: 'off',
    baseURL,
    maxRetries: 0,
    timeout: 20000,
    fetchOptions: { redirect: 'error' },
  }) : null

  return {
    breaker,
    /** Every finished model call: moves the breaker, feeds telemetry and the room metrics. */
    measure: (id: string, m: Measurement) => {
      if (m.cancelled) breaker.cancel()
      else if (m.failed && !m.reachable) breaker.failure()
      else breaker.success()
      telemetry?.record({
        op: m.op ?? 'translate', roomId: id, latencyMs: m.latencyMs, usage: m.usage,
        outcome: m.cancelled ? 'cancelled' : m.failed ? 'error' : 'ok',
      })
      record?.(id, m, rates)
    },
    /** A request that never reached the model (breaker open or a limit hit). */
    reject: (id: string, op: AiOp, reason: 'breaker' | 'rate_limited') => {
      telemetry?.record({ op, roomId: id, outcome: 'rejected', latencyMs: 0, reason })
    },
    cost: (usage?: Measurement['usage']) => price(usage, rates),
    model,
    client,
    budget,
    signal: (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  }
}
