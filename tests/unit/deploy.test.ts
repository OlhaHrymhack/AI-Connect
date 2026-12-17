import { spawnSync } from 'node:child_process'
import { expect, it, vi } from 'vitest'
import { clientIp } from '../../server/utils/clientIp'

const load = (name: string) => import(`../../scripts/${name}.mjs`)
const sha = 'a'.repeat(40)
const previous = 'b'.repeat(40)
const env = { RENDER_API_KEY: 'test-only', RENDER_SERVICE_ID: 'srv-test', APP_URL: 'https://app.example', DEPLOY_SHA: sha, RELEASE_ID: 'test' }

it('ignores unverified proxy headers and rejects ambiguous addresses', () => {
  expect(clientIp('127.0.0.1', '203.0.113.4', false)).toBe('127.0.0.1')
  expect(clientIp('127.0.0.1', '203.0.113.4, 192.0.2.1', true)).toBe('127.0.0.1')
  expect(clientIp('127.0.0.1', '203.0.113.4', true)).toBe('203.0.113.4')
})

it.each(['deploy', 'rollback', 'healthcheck', 'smoke'])('%s fails closed without configuration', (mode) => {
  const name = mode === 'rollback' ? 'deploy' : mode
  const result = spawnSync(process.execPath, [`scripts/${name}.mjs`, mode], { env: { RENDER_API_KEY: 'private-string' }, encoding: 'utf8' })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('failed')
  expect(result.stderr).not.toContain('private-string')
})

it('deploys the requested revision and only rolls back its own deployment', async () => {
  const { run } = await load('deploy')
  const saved: Record<string, string> = {}
  const storage = { read: () => saved, write: (entry: object) => Object.assign(saved, entry) }
  const api = vi.fn()
    .mockResolvedValueOnce([{ deploy: { id: 'dep-old', status: 'live', commit: { id: previous } } }])
    .mockResolvedValueOnce({ id: 'dep-new' })
    .mockResolvedValueOnce([{ deploy: { id: 'dep-unrelated' } }])
    .mockResolvedValueOnce([{ deploy: { id: 'dep-new' } }])
    .mockResolvedValueOnce({ id: 'dep-rollback' })
    .mockResolvedValueOnce({ id: 'dep-rollback', status: 'live', commit: { id: previous } })
  const check = vi.fn()
  await run('deploy', env, api, storage, check)
  expect(api).toHaveBeenCalledWith('/deploys', { commitId: sha })
  await expect(run('rollback', env, api, storage, check)).rejects.toThrow()
  await run('rollback', env, api, storage, check)
  expect(api).toHaveBeenCalledWith('/rollback', { deployId: 'dep-old' })
  expect(check).toHaveBeenCalledWith(env.APP_URL, previous, fetch, 5)
})

it('requires HTTPS, status ok and the exact health revision', async () => {
  const { health } = await load('healthcheck')
  const fake = vi.fn(async () => Response.json({ status: 'ok', commit: sha }))
  await expect(health('http://app.example', sha, fake, 1)).rejects.toThrow()
  expect(fake).not.toHaveBeenCalled()
  await expect(health(env.APP_URL, previous, fake, 1)).rejects.toThrow()
  await health(env.APP_URL, sha, fake, 1)
})

it('does not accept an old healthy SHA if the rollback itself failed', async () => {
  const { run } = await load('deploy')
  const storage = {
    read: () => ({ sha, service: env.RENDER_SERVICE_ID, release: 'test', target: 'dep-old', created: 'dep-new', commit: previous }),
    write: vi.fn(),
  }
  const api = vi.fn().mockResolvedValueOnce([{ deploy: { id: 'dep-new' } }])
    .mockResolvedValueOnce({ id: 'dep-rollback' })
    .mockResolvedValueOnce({ id: 'dep-rollback', status: 'update_failed' })
  const check = vi.fn()
  await expect(run('rollback', env, api, storage, check)).rejects.toThrow()
  expect(storage.write).not.toHaveBeenCalled()
  expect(check).not.toHaveBeenCalled()
})
