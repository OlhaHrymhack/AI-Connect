// Only the owner invokes this file through the separate eval configuration.
import { it } from 'vitest'
import { evaluate } from './run'

it('checks four translations with the live provider', async () => {
  if (process.env.CI || process.env.npm_lifecycle_event !== 'eval')
    throw new Error('NOT_RUN — use pnpm eval locally.')
  const key = process.env.NUXT_OPENAI_API_KEY?.trim()
  if (!key) throw new Error('NOT_RUN — NUXT_OPENAI_API_KEY is missing.')
  const passed = await evaluate(key, process.env.NUXT_OPENAI_MODEL || '', 'https://api.openai.com/v1', console.log)
  if (!passed) throw new Error('Translation evaluation failed.')
}, 100_000)
