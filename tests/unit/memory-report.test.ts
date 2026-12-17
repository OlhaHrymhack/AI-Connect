import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

interface Entry { path: string, type: string, lines: number, tokens: number, ageDays: number, inbound: number, outbound: number, orphan: boolean, overBudget: boolean }
interface Model { files: Entry[], broken: Array<{ from: string, target: string }>, links: number }
const load = (): Promise<{ collect: (o: object) => Model, render: (m: Model) => string, build: (o: object) => { file: string, model: Model } }> =>
  import(`../../scripts/${'memory-report'}.mjs`)

const roots: string[] = []
afterEach(() => {
  while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true })
})

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 17)

/** A small docs tree plus a skills folder, with fixed modification times. */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'memory-report-'))
  roots.push(root)
  const put = (file: string, text: string, ageDays: number) => {
    const full = join(root, file)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, text)
    utimesSync(full, new Date(NOW - ageDays * DAY), new Date(NOW - ageDays * DAY))
  }
  put('docs/project.md', '# Project\nSee [[decisions]], [[handoffs/T-001]] and [[TASKS#T-001]].\n', 1)
  put('docs/now.md', '# Now\nActive [[TASKS#T-001]]. Last [[handoffs/T-001]].\n', 0)
  put('docs/decisions.md', '# ADR\n[[lessons]] and a missing [[ghost-page]].\n```\n[[inside-code-fence]]\n```\nInline `[[inside-inline]]` too.\n', 10)
  put('docs/lessons.md', '# Lessons\nnothing\n', 30)
  put('docs/TASKS.md', '# Tasks\n[[decisions]]\n', 2)
  put('docs/handoffs/T-001.md', '# T-001\nSee [[TASKS#T-001]] and [[handoffs/T-002]].\n', 5)
  put('docs/handoffs/T-002.md', Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n') + '\n', 4) // over 30 lines, nobody links it except T-001
  put('docs/handoffs/T-003.md', '# T-003 never linked\n', 3)
  put('docs/stray.md', '# Stray knowledge nobody links\n', 6)
  put('docs/prompts/user/recorded.md', 'recorded prompt [[nowhere]]', 1) // hook records: must be ignored
  put('.claude/skills/memory/SKILL.md', '# memory\nUses [[decisions]].\n', 20)
  return { root, docs: join(root, 'docs'), skills: join(root, '.claude/skills'), out: join(root, 'out/memory-report') }
}

const options = (f: ReturnType<typeof fixture>) => ({ docsDir: f.docs, skillsDir: f.skills, outDir: f.out, now: NOW })

/** Hash of every file under a directory, to prove nothing changed. */
function snapshot(dir: string): Record<string, string> {
  const result: Record<string, string> = {}
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name)
      if (statSync(full).isDirectory()) walk(full)
      else result[relative(dir, full)] = createHash('sha256').update(readFileSync(full)).digest('hex') + statSync(full).mtimeMs
    }
  }
  walk(dir)
  return result
}

describe('memory report model', () => {
  it('classifies memory by CoALA: episodes, knowledge, procedures and working memory', async () => {
    const { collect } = await load()
    const model = collect(options(fixture()))
    const type = (path: string) => model.files.find(f => f.path === path)?.type
    expect(type('handoffs/T-001.md')).toBe('episode')
    expect(type('decisions.md')).toBe('knowledge')
    expect(type('lessons.md')).toBe('knowledge')
    expect(type('TASKS.md')).toBe('knowledge')
    expect(type('now.md')).toBe('working')
    expect(type('skills/memory/SKILL.md')).toBe('procedure')
  })

  it('ignores hook-recorded prompts', async () => {
    const { collect } = await load()
    const model = collect(options(fixture()))
    expect(model.files.some(f => f.path.startsWith('prompts'))).toBe(false)
    expect(model.broken.some(b => b.target === 'nowhere')).toBe(false)
  })

  it('finds broken links, skipping code fences and inline code', async () => {
    const { collect } = await load()
    const model = collect(options(fixture()))
    expect(model.broken).toEqual([{ from: 'decisions.md', target: 'ghost-page' }])
  })

  it('resolves links with anchors and folders, and counts them', async () => {
    const { collect } = await load()
    const model = collect(options(fixture()))
    const file = (path: string) => model.files.find(f => f.path === path)!
    expect(file('TASKS.md').inbound).toBe(3) // project, now, handoff T-001
    expect(file('decisions.md').inbound).toBe(3) // project, TASKS, skill
    expect(file('handoffs/T-001.md').outbound).toBe(2)
  })

  it('names the orphans: knowledge files nobody links to, except the entry points', async () => {
    const { collect } = await load()
    const model = collect(options(fixture()))
    expect(model.files.filter(f => f.orphan).map(f => f.path)).toEqual(['stray.md'])
    // Handoffs and skills are found by task id and by name, so having no link is normal for them.
    expect(model.files.find(f => f.path === 'handoffs/T-003.md')).toMatchObject({ inbound: 0, orphan: false })
    expect(model.files.find(f => f.path === 'skills/memory/SKILL.md')).toMatchObject({ inbound: 0, orphan: false })
    expect(model.files.find(f => f.path === 'project.md')).toMatchObject({ inbound: 0, orphan: false })
  })

  it('flags files over their budget: handoffs by lines, others by estimated tokens', async () => {
    const { collect } = await load()
    const f = fixture()
    writeFileSync(join(f.docs, 'lessons.md'), 'x'.repeat(4001 * 4))
    const model = collect({ ...options(f), budgets: { handoffLines: 30, knowledgeTokens: 4000, handoffTokens: 100000, procedureTokens: 100000, workingTokens: 100000 } })
    const over = model.files.filter(x => x.overBudget).map(x => x.path).sort()
    expect(over).toEqual(['handoffs/T-002.md', 'lessons.md'])
    expect(model.files.find(x => x.path === 'lessons.md')!.tokens).toBe(4001)
  })

  it('measures age from the given moment, and from the newest file when none is given', async () => {
    const { collect } = await load()
    const f = fixture()
    expect(collect(options(f)).files.find(x => x.path === 'lessons.md')!.ageDays).toBe(30)
    const { now: _unused, ...withoutNow } = options(f)
    // The newest file (now.md, age 0) is the reference, so the clock is never read.
    expect(collect(withoutNow).files.find(x => x.path === 'lessons.md')!.ageDays).toBe(30)
  })
})

describe('memory report output', () => {
  it('writes the same bytes twice for the same input', async () => {
    const { build } = await load()
    const f = fixture()
    const first = build(options(f))
    const html = readFileSync(first.file, 'utf8')
    const second = build(options(f))
    expect(readFileSync(second.file, 'utf8')).toBe(html)
    expect(html.startsWith('<!doctype html>')).toBe(true)
  })

  it('is a single self-contained page: no external resources and no scripts', async () => {
    const { build } = await load()
    const html = readFileSync(build(options(fixture())).file, 'utf8')
    expect(html).not.toMatch(/(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i)
    expect(html).not.toMatch(/url\(\s*["']?(?:https?:)?\/\//i)
    expect(html).not.toMatch(/<script|<link|@import|<iframe/i)
    expect(html).toContain('<svg')
    for (const name of ['decisions.md', 'ghost-page', 'handoffs/T-003.md', 'stray.md']) expect(html).toContain(name)
  })

  it('shows names and numbers only: never the content of a document, and escapes what it shows', async () => {
    const { build } = await load()
    const f = fixture()
    writeFileSync(join(f.docs, 'lessons.md'), '# Lessons\nSECRET-CONTENT-123 and [[<img src=x onerror=1>]]\n')
    const html = readFileSync(build(options(f)).file, 'utf8')
    expect(html).not.toContain('SECRET-CONTENT-123')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x')
  })

  it('writes only inside the output folder and never changes docs or skills', async () => {
    const { build } = await load()
    const f = fixture()
    const before = snapshot(f.root)
    const { file } = build(options(f))
    // The returned path is the real one (on macOS /var is /private/var).
    expect(relative(realpathSync(f.out), file)).toBe('index.html')
    const after = snapshot(f.root)
    const changed = Object.keys(after).filter(key => before[key] !== after[key])
    expect(changed).toEqual(['out/memory-report/index.html'])
    expect(Object.keys(before).every(key => after[key] === before[key])).toBe(true)
  })

  it('refuses an output folder that is, or contains, the sources', async () => {
    const { build } = await load()
    const f = fixture()
    for (const outDir of [f.docs, join(f.docs, 'handoffs'), f.root, f.skills, join(f.root, '.factory/evidence')])
      expect(() => build({ ...options(f), outDir }), outDir).toThrow(/output/i)
  })

  it('never writes through a symlink: not the output folder, its parent or a dangling index.html', async () => {
    const { build } = await load()
    const f = fixture()
    const before = snapshot(f.root)
    // The output folder is a link to docs.
    mkdirSync(join(f.root, 'out'), { recursive: true })
    symlinkSync(f.docs, join(f.root, 'out/to-docs'))
    expect(() => build({ ...options(f), outDir: join(f.root, 'out/to-docs') })).toThrow(/output/i)
    // Its parent is a link to docs.
    symlinkSync(f.docs, join(f.root, 'linked-parent'))
    expect(() => build({ ...options(f), outDir: join(f.root, 'linked-parent/report') })).toThrow(/output/i)
    // The report file is a dangling link to somewhere else.
    const elsewhere = mkdtempSync(join(tmpdir(), 'memory-report-elsewhere-'))
    roots.push(elsewhere)
    mkdirSync(f.out, { recursive: true })
    symlinkSync(join(elsewhere, 'planted.html'), join(f.out, 'index.html'))
    expect(() => build(options(f))).toThrow(/output/i)
    expect(readdirSync(elsewhere)).toEqual([])
    // A dangling link as the output folder itself.
    symlinkSync(join(elsewhere, 'nothing'), join(f.root, 'dangling'))
    expect(() => build({ ...options(f), outDir: join(f.root, 'dangling') })).toThrow(/output/i)
    expect(readdirSync(elsewhere)).toEqual([])
    const after = snapshot(f.docs)
    for (const key of Object.keys(before).filter(k => k.startsWith('docs/'))) expect(after[key.slice(5)]).toBe(before[key])
  })

  it('does not follow symlinks out of docs', async () => {
    const { collect } = await load()
    const f = fixture()
    const outside = mkdtempSync(join(tmpdir(), 'memory-report-outside-'))
    roots.push(outside)
    writeFileSync(join(outside, 'secret.md'), '# outside')
    symlinkSync(outside, join(f.docs, 'linked'))
    symlinkSync(join(outside, 'secret.md'), join(f.docs, 'linked-file.md'))
    expect(collect(options(f)).files.some(x => x.path.includes('linked'))).toBe(false)
  })
})

describe('command line', () => {
  it('exits 0 on the real docs and creates the report', () => {
    const out = mkdtempSync(join(tmpdir(), 'memory-report-cli-'))
    roots.push(out)
    const run = spawnSync(process.execPath, ['scripts/memory-report.mjs', '--out', join(out, 'report')], { encoding: 'utf8' })
    expect(run.status, run.stderr).toBe(0)
    expect(statSync(join(out, 'report/index.html')).size).toBeGreaterThan(1000)
    expect(run.stdout).toContain('index.html')
  })

  it('fails with a message, not a stack, on a missing docs folder', () => {
    const run = spawnSync(process.execPath, ['scripts/memory-report.mjs', '--docs', '/nonexistent-docs-dir', '--out', join(tmpdir(), 'memory-report-never')], { encoding: 'utf8' })
    expect(run.status).not.toBe(0)
    expect(run.stderr).toMatch(/docs/i)
    expect(run.stderr).not.toMatch(/\n\s+at /)
  })
})
