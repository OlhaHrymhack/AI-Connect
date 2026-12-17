import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { test } from '@playwright/test'

test('deployment smoke uses two independent browser sessions on the local build', async () => {
  await promisify(execFile)(process.execPath, [
    '--input-type=module', '-e', "import { smoke } from './scripts/smoke.mjs'; await smoke('http://127.0.0.1:4314')",
  ], { timeout: 25000 })
})

test('smoke exits with an error when the page has no room form', async () => {
  const result = await promisify(execFile)(process.execPath, [
    '--input-type=module', '-e', "import { smoke } from './scripts/smoke.mjs'; await smoke('http://127.0.0.1:4311')",
  ], { timeout: 15000 }).catch(error => error)
  if (result.code !== 1 || result.killed || !result.stderr.includes('Timeout')) throw new Error('Expected a bounded Playwright timeout')
})
