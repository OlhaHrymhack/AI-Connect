import { setTimeout as delay } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cli, health, origin } from './healthcheck.mjs'

export async function run(mode, env, api, storage, check) {
  const { DEPLOY_SHA: sha, APP_URL: url, RELEASE_ID: release, RENDER_SERVICE_ID: service } = env
  origin(url)
  if (!release || !env.RENDER_API_KEY || !/^srv-[\w-]+$/.test(service) || !/^[a-f0-9]{40}$/.test(sha))
    throw new Error('Missing deployment configuration')

  if (mode === 'deploy') {
    storage.write({})
    const [current] = await api('/deploys?status=live&limit=1')
    const old = current?.deploy
    if (old?.status !== 'live' || !old.id || !/^[a-f0-9]{40}$/.test(old.commit?.id) || old.commit.id === sha)
      throw new Error('No distinct rollback target')
    const previous = { target: old.id, commit: old.commit.id, sha, service, release }
    storage.write(previous)
    const next = await api('/deploys', { commitId: sha })
    if (!next?.id) throw new Error('Missing deployment id')
    storage.write({ ...previous, created: next.id })
    return
  }
  if (mode !== 'rollback') throw new Error('Invalid command')
  const saved = storage.read()
  if (!saved.created || saved.sha !== sha || saved.service !== service || saved.release !== release)
    throw new Error('Missing matching deploy')
  const [latest] = await api('/deploys?limit=1')
  if (latest?.deploy.id !== saved.created) throw new Error('Deployment changed')
  const rollback = await api('/rollback', { deployId: saved.target })
  if (!rollback?.id) throw new Error('Rollback not acknowledged')
  const deadline = Date.now() + 200000
  while (Date.now() < deadline) {
    const result = await api('/deploys/' + encodeURIComponent(rollback.id))
    if (result?.id !== rollback.id) throw new Error('Wrong rollback')
    if (result.status === 'live') {
      if (result.commit?.id !== saved.commit) throw new Error('Wrong revision')
      await check(url, saved.commit, fetch, 5)
      storage.write({})
      return
    }
    if (!['created', 'queued', 'build_in_progress', 'pre_deploy_in_progress', 'update_in_progress'].includes(result.status))
      throw new Error('Rollback failed')
    await delay(4000)
  }
  throw new Error('Rollback timed out')
}

cli(import.meta.url, async () => {
  const env = process.env
  const key = createHash('sha256').update(JSON.stringify([env.RELEASE_ID, env.RENDER_SERVICE_ID, env.DEPLOY_SHA])).digest('hex')
  const file = `.factory/tmp/rollback-${key}.json`
  const api = async (path, body) => {
    const response = await fetch(`https://api.render.com/v1/services/${env.RENDER_SERVICE_ID}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Authorization': `Bearer ${env.RENDER_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) throw new Error('Render failed')
    return response.status === 204 ? null : response.json()
  }
  mkdirSync('.factory/tmp', { recursive: true })
  await run(process.argv[2], env, api, {
    read: () => JSON.parse(readFileSync(file, 'utf8')),
    write: data => writeFileSync(file, JSON.stringify(data), { mode: 0o600 }),
  }, health)
})
