import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

export function origin(url) {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || parsed.href !== parsed.origin + '/') throw new Error('Invalid APP_URL')
  return parsed.origin
}

export async function health(url, sha, request = fetch, attempts = 30) {
  const endpoint = origin(url) + '/api/health'
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Invalid SHA')
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await request(endpoint, { redirect: 'error', signal: AbortSignal.timeout(4000), cache: 'no-store' })
      const body = await response.json()
      if (response.ok && body.status === 'ok' && body.commit === sha) return
    }
    catch { /* transient startup failure */ }
    if (i + 1 < attempts) await delay(5000)
  }
  throw new Error('Health mismatch')
}

export function cli(file, action) {
  if (process.argv[1] && file === pathToFileURL(process.argv[1]).href) {
    Promise.resolve().then(action).then(() => console.log('check passed')).catch(() => {
      console.error('Operation failed. Check service configuration and deployment status.')
      process.exitCode = 1
    })
  }
}

cli(import.meta.url, () => health(process.env.APP_URL, process.env.DEPLOY_SHA))
