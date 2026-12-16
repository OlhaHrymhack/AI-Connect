import OpenAI from 'openai'
import { createAiBudget } from './budget'

interface Config {
  openaiApiKey: string
  openaiBaseUrl: string
  openaiModel: string
  aiGlobalPerHour: number | string
  aiGlobalPerDay: number | string
}

export function createAi(config: Config) {
  const budget = createAiBudget(Number(config.aiGlobalPerHour), Number(config.aiGlobalPerDay))
  const model = config.openaiModel || 'gpt-5.4-nano'
  // Restrict custom endpoints to the local machine.
  const baseURL = config.openaiBaseUrl || 'https://api.openai.com/v1'
  const allowed = baseURL === 'https://api.openai.com/v1'
    || /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\//.test(baseURL)
  const client = allowed && config.openaiApiKey ? new OpenAI({
    apiKey: config.openaiApiKey,
    baseURL,
    maxRetries: 0,
    timeout: 20000,
    fetchOptions: { redirect: 'error' },
  }) : null

  return {
    model,
    client,
    budget,
    signal: (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(20000)]),
  }
}
