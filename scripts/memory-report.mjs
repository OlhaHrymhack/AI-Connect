#!/usr/bin/env node
// Static report on the long-term memory of the project (ADR-018, T-029).
// Read-only on docs/ and the skills folder; writes one HTML file into the output folder.
// The report shows names and numbers only: never the content of a document.
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const DAY = 86_400_000
export const DEFAULT_BUDGETS = {
  handoffLines: 30, // skill `memory`: a handoff is under 30 lines
  handoffTokens: 1500,
  knowledgeTokens: 10_000,
  procedureTokens: 3000,
  workingTokens: 800,
}
const TYPES = [
  ['working', 'Робоча пам\'ять (now)'],
  ['knowledge', 'Знання (decisions, lessons, spec)'],
  ['episode', 'Епізоди (handoffs)'],
  ['procedure', 'Процедури (skills)'],
]
const COLORS = { working: '#8a6d00', knowledge: '#1f5fae', episode: '#2a7a3b', procedure: '#7b3fa0' }
// Entry points that nobody has to link to.
const ROOTS = new Set(['project.md', 'now.md'])
// Handoffs are found by task id and skills by name, so only knowledge files can be orphans.
const LINKED_BY_LINKS = new Set(['knowledge'])
// Prompts are recorded by hooks and are never loaded into context.
const SKIPPED = new Set(['prompts'])

/** Markdown files under a folder, relative paths with '/', symlinks never followed, in a stable order. */
function markdownFiles(dir, skip = new Set()) {
  const found = []
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.isSymbolicLink()) continue
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        if (current === dir && skip.has(entry.name)) continue
        walk(full)
      }
      else if (entry.isFile() && entry.name.endsWith('.md')) found.push(relative(dir, full).split(sep).join('/'))
    }
  }
  walk(dir)
  return found
}

function typeOf(path) {
  if (path.startsWith('skills/')) return 'procedure'
  if (path.startsWith('handoffs/')) return 'episode'
  if (path === 'now.md') return 'working'
  return 'knowledge'
}

/** `[[target]]`, `[[target#anchor]]`, `[[target|alias]]`; links in code are not links. */
function linksOf(text) {
  const plain = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  return [...plain.matchAll(/\[\[([^\]\n]+)\]\]/g)].map(m => m[1].split('|')[0].split('#')[0].trim().replace(/\.md$/, '')).filter(Boolean)
}

/** Collects the memory files and the links between them. */
export function collect({ docsDir = 'docs', skillsDir = '.claude/skills', now, budgets = {} } = {}) {
  if (!existsSync(docsDir) || !statSync(docsDir).isDirectory()) throw new Error(`docs folder not found: ${docsDir}`)
  const limit = { ...DEFAULT_BUDGETS, ...budgets }
  const sources = markdownFiles(docsDir, SKIPPED).map(path => ({ path, full: join(docsDir, path) }))
  if (existsSync(skillsDir)) {
    for (const path of markdownFiles(skillsDir)) sources.push({ path: `skills/${path}`, full: join(skillsDir, path) })
  }
  const known = new Map(sources.map(s => [s.path.replace(/\.md$/, ''), s.path]))
  // A link like [[SPEC]] may also name a nested file by its last part, when that is unambiguous.
  const byName = new Map()
  for (const s of sources) {
    const name = basename(s.path, '.md')
    byName.set(name, byName.has(name) ? null : s.path)
  }
  const resolveLink = target => known.get(target) ?? byName.get(target) ?? null

  const files = sources.map((s) => {
    const text = readFileSync(s.full, 'utf8')
    const bytes = Buffer.byteLength(text)
    const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
    const targets = new Set()
    const broken = new Set()
    for (const link of linksOf(text)) {
      const to = resolveLink(link)
      if (to) { if (to !== s.path) targets.add(to) }
      else broken.add(link)
    }
    return { path: s.path, type: typeOf(s.path), bytes, lines, tokens: Math.ceil(bytes / 4), mtime: statSync(s.full).mtimeMs, targets, broken }
  })

  // No clock: without an explicit moment the newest file is the reference.
  const reference = now ?? Math.max(0, ...files.map(f => f.mtime))
  const inbound = new Map(files.map(f => [f.path, new Set()]))
  for (const f of files) for (const to of f.targets) inbound.get(to).add(f.path)

  const overBudget = (f) => {
    if (f.type === 'episode') return f.lines > limit.handoffLines || f.tokens > limit.handoffTokens
    return f.tokens > limit[{ knowledge: 'knowledgeTokens', procedure: 'procedureTokens', working: 'workingTokens' }[f.type]]
  }
  const entries = files.map(f => ({
    path: f.path,
    type: f.type,
    lines: f.lines,
    tokens: f.tokens,
    ageDays: Math.max(0, Math.floor((reference - f.mtime) / DAY)),
    inbound: inbound.get(f.path).size,
    outbound: f.targets.size,
    orphan: LINKED_BY_LINKS.has(f.type) && inbound.get(f.path).size === 0 && !ROOTS.has(f.path),
    overBudget: overBudget(f),
  })).sort((a, b) => (a.path < b.path ? -1 : 1))

  return {
    files: entries,
    edges: files.flatMap(f => [...f.targets].map(to => [f.path, to])).sort((a, b) => (a.join() < b.join() ? -1 : 1)),
    broken: files.flatMap(f => [...f.broken].map(target => ({ from: f.path, target }))).sort((a, b) => (`${a.from}\0${a.target}` < `${b.from}\0${b.target}` ? -1 : 1)),
    links: files.reduce((sum, f) => sum + f.targets.size + f.broken.size, 0),
    budgets: limit,
  }
}

const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c])

function graph(model) {
  const column = { working: 0, knowledge: 1, episode: 2, procedure: 3 }
  const slots = { working: 0, knowledge: 0, episode: 0, procedure: 0 }
  const place = new Map()
  for (const f of model.files) place.set(f.path, { x: 130 + column[f.type] * 280, y: 60 + slots[f.type]++ * 24 })
  const height = 80 + Math.max(...Object.values(slots)) * 24
  const lines = model.edges.map(([from, to]) => {
    const a = place.get(from)
    const b = place.get(to)
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" />`
  }).join('')
  const heads = TYPES.map(([type, label]) => `<text x="${130 + column[type] * 280}" y="24" class="head" fill="${COLORS[type]}">${esc(label)}</text>`).join('')
  const nodes = model.files.map((f) => {
    const { x, y } = place.get(f.path)
    const flags = `${f.orphan ? ' orphan' : ''}${f.overBudget ? ' over' : ''}`
    return `<g class="node${flags}"><title>${esc(f.path)}: ${f.tokens} ток., ${f.ageDays} дн., вхідних ${f.inbound}</title><circle cx="${x}" cy="${y}" r="5" fill="${COLORS[f.type]}" /><text x="${x + 9}" y="${y + 4}">${esc(basename(f.path, '.md'))}</text></g>`
  }).join('')
  return `<svg viewBox="0 0 1100 ${height}" width="100%" role="img" aria-label="Граф зв'язків між файлами пам'яті"><g class="edges">${lines}</g>${heads}${nodes}</svg>`
}

/** One self-contained HTML page: inline CSS and SVG, no scripts, no external resources. */
export function render(model) {
  const flag = (on, text) => (on ? `<span class="flag">${text}</span>` : '')
  const rows = model.files.map(f => `<tr><td>${esc(f.path)}</td><td>${esc(f.type)}</td><td class="n">${f.lines}</td><td class="n">${f.tokens}</td><td class="n">${f.ageDays}</td><td class="n">${f.inbound}</td><td class="n">${f.outbound}</td><td>${flag(f.orphan, 'сирота')}${flag(f.overBudget, 'понад бюджет')}</td></tr>`).join('')
  const broken = model.broken.length
    ? model.broken.map(b => `<tr><td>${esc(b.from)}</td><td>[[${esc(b.target)}]]</td></tr>`).join('')
    : '<tr><td colspan="2">Битих посилань немає</td></tr>'
  const total = model.files.reduce((sum, f) => sum + f.tokens, 0)
  const budgets = Object.entries(model.budgets).map(([key, value]) => `${esc(key)}=${esc(value)}`).join(', ')
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Звіт довготривалої пам'яті</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif}
body{margin:24px auto;max-width:1120px;padding:0 16px;line-height:1.45}
h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:28px}
table{border-collapse:collapse;width:100%;font-size:.88rem}
th,td{border-bottom:1px solid #8884;padding:4px 8px;text-align:left}th{position:sticky;top:0;background:Canvas}
td.n{text-align:right;font-variant-numeric:tabular-nums}
.flag{display:inline-block;margin-right:6px;padding:0 6px;border-radius:8px;background:#b4530944;font-size:.8rem}
svg{border:1px solid #8884;border-radius:6px}svg text{font-size:12px;fill:currentColor}svg .head{font-weight:600}
.edges line{stroke:#8886;stroke-width:1}
.orphan circle{stroke:#d33;stroke-width:3}.over text{font-weight:700}
.sum{display:flex;gap:24px;flex-wrap:wrap}.sum div{border:1px solid #8884;border-radius:6px;padding:8px 14px}
</style>
</head>
<body>
<h1>Звіт довготривалої пам'яті</h1>
<p>Лише імена файлів і числа, без вмісту документів. Токени — оцінка: розмір у байтах ÷ 4. Вік рахується від найновішого файлу (або від заданого моменту).</p>
<div class="sum">
<div>Файлів: <b>${model.files.length}</b></div>
<div>Токенів (оцінка): <b>${total}</b></div>
<div>Посилань: <b>${model.links}</b></div>
<div>Битих: <b>${model.broken.length}</b></div>
<div>Сиріт: <b>${model.files.filter(f => f.orphan).length}</b></div>
<div>Понад бюджет: <b>${model.files.filter(f => f.overBudget).length}</b></div>
</div>
<h2>Граф зв'язків</h2>
${graph(model)}
<p>Червоне коло: сирота (файл знань, на який ніхто не посилається; handoff-и й skills знаходять за номером задачі чи назвою). Жирний підпис: понад бюджет.</p>
<h2>Файли</h2>
<table><thead><tr><th>Файл</th><th>Тип</th><th>Рядків</th><th>Токенів</th><th>Вік, дн.</th><th>Вхідних</th><th>Вихідних</th><th>Позначки</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Биті посилання</h2>
<table><thead><tr><th>У файлі</th><th>Посилання</th></tr></thead><tbody>${broken}</tbody></table>
<h2>Бюджети</h2>
<p>${budgets}</p>
</body>
</html>
`
}

/** The real path of the nearest existing ancestor, followed by the part that does not exist yet. */
function realish(path) {
  let current = resolve(path)
  const rest = []
  while (!existsSync(current)) {
    // A dangling symlink exists for lstat but not for existsSync: it must not be written through.
    try { if (lstatSync(current).isSymbolicLink()) throw new Error(`unsafe output folder: ${path}`) }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    rest.unshift(basename(current))
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  return join(realpathSync(current), ...rest)
}

/** Writes index.html into outDir. Refuses an output folder that holds, or sits inside, the sources. */
export function build({ outDir = 'out/memory-report', ...options } = {}) {
  const docsDir = options.docsDir ?? 'docs'
  const skillsDir = options.skillsDir ?? '.claude/skills'
  const root = resolve(docsDir, '..')
  const inside = (a, b) => a === b || a.startsWith(b + sep)
  const out = realish(outDir)
  // Real paths on both sides, so a symlinked folder cannot lead the write into the sources.
  const guarded = [docsDir, skillsDir, join(root, '.factory'), join(root, '.claude'), join(root, '.git'), root].map(realish)
  const bad = guarded.slice(0, 5).some(dir => inside(out, dir) || inside(dir, out)) || out === guarded[5]
  if (bad || existsSync(outDir) && lstatSync(outDir).isSymbolicLink()) throw new Error(`unsafe output folder: ${outDir}`)
  const model = collect(options)
  mkdirSync(out, { recursive: true })
  const file = join(out, 'index.html')
  // A symlink at the target (even a dangling one) would send the write elsewhere.
  try { if (lstatSync(file).isSymbolicLink()) throw new Error(`unsafe output file: ${file}`) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  writeFileSync(file, render(model))
  return { file, model }
}

function cli(argv) {
  const option = (name, fallback) => {
    const at = argv.indexOf(name)
    return at >= 0 && argv[at + 1] ? argv[at + 1] : fallback
  }
  try {
    const now = option('--now')
    const { file, model } = build({
      docsDir: option('--docs', 'docs'),
      skillsDir: option('--skills', '.claude/skills'),
      outDir: option('--out', 'out/memory-report'),
      ...(now ? { now: Date.parse(now) } : {}),
    })
    console.log(`memory-report: ${model.files.length} files, ${model.broken.length} broken links, ${model.files.filter(f => f.orphan).length} orphans -> ${file}`)
  }
  catch (error) {
    console.error(`memory-report: ${error.message}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) cli(process.argv.slice(2))
