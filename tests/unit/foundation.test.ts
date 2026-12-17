import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { healthPayload } from '../../server/utils/health'
import { isAllowedOrigin } from '../../server/utils/origin'
import { assertLocalAiUrl, testAiEnv } from '../env'

describe('health', () => {
  it('reports the deployed commit', () => {
    expect(healthPayload({ RENDER_GIT_COMMIT: 'abc123' })).toEqual({ status: 'ok', commit: 'abc123' })
    expect(healthPayload({})).toEqual({ status: 'ok', commit: 'unknown' })
  })
})

describe('origin check', () => {
  const allowed = 'https://app.example.com'
  it('accepts only the exact configured origin', () => {
    expect(isAllowedOrigin(allowed, allowed)).toBe(true)
    for (const origin of [undefined, null, '', 'null', 'https://app.example.com.evil.test', 'http://app.example.com'])
      expect(isAllowedOrigin(origin, allowed)).toBe(false)
  })
  it('rejects everything when no origin is configured', () => {
    expect(isAllowedOrigin(allowed, '')).toBe(false)
    expect(isAllowedOrigin('', '')).toBe(false)
  })
})

describe('AI environment in tests', () => {
  it('uses a fake key and a loopback server', () => {
    expect(process.env.NUXT_OPENAI_API_KEY).toBe('fake-test-key')
    expect(testAiEnv().NUXT_OPENAI_BASE_URL).toMatch(/^http:\/\/127\.0\.0\.1/)
  })
  it('refuses a remote address', () => {
    for (const url of ['https://api.openai.com/v1', 'http://127.0.0.1.evil.test/v1', ''])
      expect(() => assertLocalAiUrl(url)).toThrow(/local fake AI/)
  })
})

describe('check-secrets', () => {
  const script = join(import.meta.dirname, '../../scripts/check-secrets.mjs')
  const scan = (content: string, path = 'file.js', ignored = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'secrets-'))
    execFileSync('git', ['init', '-q'], { cwd: dir })
    if (ignored) writeFileSync(join(dir, '.gitignore'), ignored)
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
    return spawnSync('node', [script], { cwd: dir, encoding: 'utf8' })
  }
  it('fails on a key and does not print it', () => {
    const fake = 'sk-' + 'proj-' + 'A1b2C3d4'.repeat(4)
    const run = scan(`const k = "${fake}"`)
    expect(run.status).toBe(1)
    expect(run.stdout + run.stderr).toContain('file.js')
    expect(run.stdout + run.stderr).not.toContain(fake)
  })
  it('passes clean files and says when the bundle was not scanned', () => {
    const run = scan('const task = "risk-based"')
    expect(run.status).toBe(0)
    expect(run.stderr).toContain('not built')
  })
  it('scans the client bundle', () => {
    const fake = 'sk-' + 'proj-' + 'A1b2C3d4'.repeat(4)
    // ignored by git, so only the bundle walk can find it
    const run = scan(`x="${fake}"`, '.output/public/app.js', '.output/\n')
    expect(run.status).toBe(1)
    expect(run.stdout + run.stderr).toContain('.output/public/app.js')
  })
  it('fails on an environment file that git would commit', () => {
    const run = scan('A=1', 'config/.env.sample')
    expect(run.status).toBe(1)
    expect(run.stderr).toContain('is not ignored')
  })
})
