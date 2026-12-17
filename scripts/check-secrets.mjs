#!/usr/bin/env node
// Fails when a credential is committed or shipped to the browser. Never prints the value.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

const PATTERNS = [
  /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\brnd_[A-Za-z0-9]{24,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/=]{20}/,
]

const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : [])

const repo = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { encoding: 'utf8' })
  .split('\0').filter(Boolean)

const problems = []
if (!existsSync('.output/public')) console.warn('check-secrets: client bundle is not built, only repository files are scanned')
for (const file of new Set([...repo, ...walk('.output/public')])) {
  const name = basename(file)
  // An environment file that git would pick up is a failure by itself; it is not opened.
  if (name.startsWith('.env') && name !== '.env.example') {
    problems.push(`${file}: environment file is not ignored`)
    continue
  }
  if (!existsSync(file) || !statSync(file).isFile()) continue
  const text = readFileSync(file, 'utf8')
  if (PATTERNS.some((p) => p.test(text))) problems.push(`${file}: looks like a credential`)
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('check-secrets: ok')
