import OpenAI from 'openai'
import { price, type Measurement } from './metrics'
import { createAiBudget } from './budget'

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

export function createAi(config: Config, record?: (id: string, m: Measurement, rates: { input?: number, output?: number }) => void) {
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
    measure: (id: string, m: Measurement) => record?.(id, m, rates),
    cost: (usage?: Measurement['usage']) => price(usage, rates),
    model,
    client,
    budget,
    signal: (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  }
}
