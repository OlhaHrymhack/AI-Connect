// Shared deterministic core of the factory. No LLM calls, no dependencies.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(
  process.env.FACTORY_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'),
);
export const at = (...p) => path.join(ROOT, ...p);

export class FactoryError extends Error {}
export const fail = (msg) => { throw new FactoryError(msg); };

export const sha = (data) => crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);
const readText = (rel, fallback = '') => (fs.existsSync(at(rel)) ? fs.readFileSync(at(rel), 'utf8') : fallback);
export const readJSON = (rel, fallback) => (fs.existsSync(at(rel)) ? JSON.parse(readText(rel)) : fallback);

export function writeAtomic(rel, content) {
  const file = at(rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

export const config = () => readJSON('.factory/config.json') ?? fail('.factory/config.json is missing');

// ---------- git / source hash ----------
export const git = (...args) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
export const headSha = () => { try { return git('rev-parse', 'HEAD').trim(); } catch { return null; } };

// Knowledge and runtime records do not invalidate code evidence.
export const isSource = (f) =>
  !/^(docs\/|\.factory\/(evidence|prompts|tmp)\/|\.factory\/(state|integrity)\.json$)/.test(f);

export function sourceHash() {
  const files = git('ls-files', '-co', '--exclude-standard', '-z').split('\0').filter((f) => f && isSource(f)).sort();
  const h = crypto.createHash('sha256');
  for (const f of files) {
    if (!fs.existsSync(at(f))) continue; // deleted in working tree
    h.update(f).update('\0').update(fs.readFileSync(at(f))).update('\0');
  }
  return h.digest('hex').slice(0, 16);
}
export const configHash = () => sha(readText('.factory/config.json'));

export const dirtySource = () =>
  git('status', '--porcelain', '-z', '--untracked-files=all').split('\0')
    .filter((l) => l.length > 3).map((l) => l.slice(3)).filter(isSource);

// ---------- backlog (docs/TASKS.md is the only source of task definitions) ----------
export const TASK_SECTIONS = ['Goal', 'Context', 'Scope', 'Out of scope', 'Acceptance criteria',
  'Implementation constraints', 'Test strategy', 'Definition of Done'];
export const RISKS = ['FAST', 'BALANCED', 'STRONG'];

export function parseTasks(md = readText('docs/TASKS.md')) {
  const tasks = new Map();
  const clean = md.replace(/<!--[\s\S]*?-->/g, '');
  for (const block of clean.split(/^(?=## )/m)) {
    const head = block.match(/^## (T-\d+)\s*[:—-]\s*(.+)$/m);
    if (!head) continue;
    const [, id, title] = head;
    if (tasks.has(id)) fail(`duplicate task id ${id}`);
    const meta = (name) => block.match(new RegExp(`^- ${name}:\\s*(.*)$`, 'mi'))?.[1].trim() ?? '';
    const sections = {};
    for (const part of block.split(/^### /m).slice(1)) {
      const [name, ...body] = part.split('\n');
      sections[name.trim()] = body.join('\n').trim();
    }
    const deps = meta('Depends on');
    tasks.set(id, {
      id, title: title.trim(),
      priority: Number(meta('Priority') || 100),
      risk: meta('Risk').toUpperCase(),
      deps: !deps || /^none$/i.test(deps) ? [] : deps.match(/T-\d+/g) ?? fail(`${id}: bad "Depends on"`),
      qa: /^required$/i.test(meta('QA')),
      sections, hash: sha(block.trim()),
    });
  }
  return tasks;
}

export function readiness(task, tasks) {
  const problems = [];
  if (!RISKS.includes(task.risk)) problems.push(`risk must be one of ${RISKS.join('/')}`);
  for (const s of TASK_SECTIONS) if (!task.sections[s]) problems.push(`missing section "${s}"`);
  for (const d of task.deps) if (!tasks.has(d)) problems.push(`unknown dependency ${d}`);
  const seen = new Set();
  const cyclic = (id) => (tasks.get(id)?.deps ?? []).some(
    (d) => d === task.id || (!seen.has(d) && seen.add(d) && cyclic(d)));
  if (cyclic(task.id)) problems.push('dependency cycle');
  return problems;
}

// ---------- state ----------
export const TRANSITIONS = {
  BACKLOG: ['READY', 'BLOCKED'],
  READY: ['IN_PROGRESS', 'BACKLOG', 'BLOCKED'],
  IN_PROGRESS: ['VERIFYING', 'BLOCKED'],
  VERIFYING: ['REVIEWING', 'QA', 'DONE', 'IN_PROGRESS', 'BLOCKED'],
  REVIEWING: ['VERIFYING', 'QA', 'DONE', 'IN_PROGRESS', 'BLOCKED'],
  QA: ['VERIFYING', 'DONE', 'IN_PROGRESS', 'BLOCKED'],
  BLOCKED: ['BACKLOG'],
  DONE: [],
};
export const ACTIVE = ['IN_PROGRESS', 'VERIFYING', 'REVIEWING', 'QA'];
const emptyState = () => ({ version: 1, approvedAt: null, activeTask: null, tasks: {}, updatedAt: null });
export const loadState = () => readJSON('.factory/state.json') ?? emptyState();

export function transition(state, id, to, patch = {}) {
  const t = state.tasks[id] ?? fail(`unknown task ${id}`);
  if (!TRANSITIONS[t.status].includes(to)) fail(`illegal transition ${id}: ${t.status} -> ${to}`);
  Object.assign(t, patch, { status: to, updatedAt: new Date().toISOString() });
  state.activeTask = ACTIVE.includes(to) ? id : state.activeTask === id ? null : state.activeTask;
  return t;
}

// Read-modify-write under an exclusive lock so hooks and CLI cannot interleave.
export function mutate(fn) {
  const lock = at('.factory/.lock');
  fs.mkdirSync(at('.factory'), { recursive: true });
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
      if (age > 30_000) { try { fs.rmdirSync(lock); } catch {} continue; }
      if (i > 100) fail('state is locked by another process');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try {
    const state = loadState();
    const result = fn(state);
    state.updatedAt = new Date().toISOString();
    writeAtomic('.factory/state.json', JSON.stringify(state, null, 2) + '\n');
    writeAtomic('docs/now.md', renderNow(state));
    return result;
  } finally {
    fs.rmdirSync(lock);
  }
}

export function nextTask(state, tasks = parseTasks()) {
  return [...tasks.values()]
    .filter((t) => state.tasks[t.id]?.status === 'READY')
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))[0] ?? null;
}

// Promote/demote BACKLOG<->READY from dependencies and task readiness.
export function sync(state, tasks = parseTasks()) {
  for (const task of tasks.values()) {
    const t = (state.tasks[task.id] ??= { status: 'BACKLOG', attempts: 0, evidence: [] });
    if (!['BACKLOG', 'READY'].includes(t.status)) continue;
    const ready = !readiness(task, tasks).length && task.deps.every((d) => state.tasks[d]?.status === 'DONE');
    const want = ready ? 'READY' : 'BACKLOG';
    if (t.status !== want) transition(state, task.id, want);
  }
}

export function renderNow(state) {
  const entries = Object.entries(state.tasks);
  const by = (s) => entries.filter(([, t]) => t.status === s).map(([id]) => id);
  const active = state.activeTask && state.tasks[state.activeTask];
  const lines = [
    '# Now', '', '_Generated from `.factory/state.json`. Do not edit._', '',
    `- Approved: ${state.approvedAt ?? 'no'}`,
    `- Active task: ${state.activeTask ? `${state.activeTask} (${active.status}, repairs ${active.attempts}) — see [[TASKS#${state.activeTask}]]` : 'none'}`,
    `- Done: ${by('DONE').length}/${entries.length}`,
    `- Ready: ${by('READY').join(', ') || 'none'}`,
    `- Last result: ${state.lastResult ?? 'none'}`,
    `- Blockers: ${by('BLOCKED').map((id) => `${id}: ${state.tasks[id].blocker}`).slice(0, 5).join('; ') || 'none'}`,
    `- Next action: ${active?.nextAction ?? (by('READY').length ? 'factory.mjs next' : 'none')}`,
    `- Last handoff: ${state.lastHandoff ? `[[${state.lastHandoff}]]` : 'none'}`,
  ];
  return lines.join('\n') + '\n';
}

// ---------- integrity of protected artifacts ----------
function walk(rel) {
  if (!fs.existsSync(at(rel))) return [];
  if (!fs.statSync(at(rel)).isDirectory()) return [rel];
  return fs.readdirSync(at(rel)).flatMap((n) => walk(`${rel}/${n}`));
}
export const protectedManifest = () => Object.fromEntries(
  config().protectedPaths.flatMap(walk).filter((f) => !f.endsWith('.tmp')).sort()
    .map((f) => [f, sha(fs.readFileSync(at(f)))]));

export function integrityViolations() {
  const locked = readJSON('.factory/integrity.json');
  if (!locked) return ['not approved: .factory/integrity.json is missing'];
  const now = protectedManifest();
  return [...new Set([...Object.keys(locked), ...Object.keys(now)])]
    .filter((f) => locked[f] !== now[f])
    .map((f) => `${f} ${!now[f] ? 'deleted' : !locked[f] ? 'added' : 'modified'} since approval`);
}

// ---------- evidence (append-only, one file per run) ----------
const DIR = { verify: 'tasks', review: 'reviews', qa: 'qa', release: 'releases', deploy: 'releases' };

export function writeEvidence(gate, id, data) {
  if (!/^[\w.-]+$/.test(id)) fail(`bad id ${id}`);
  const now = new Date().toISOString();
  const runId = `${now.replace(/[-:.]/g, '')}-${crypto.randomBytes(3).toString('hex')}`;
  const rel = `.factory/evidence/${DIR[gate]}/${id}-${gate}-${runId}.json`;
  const record = { runId, id, gate, timestamp: now, sourceHash: sourceHash(), configHash: configHash(), revision: headSha(), ...data };
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  return { ...record, ref: rel };
}

export function latestEvidence(gate, id) {
  const dir = `.factory/evidence/${DIR[gate]}`;
  const prefix = `${id}-${gate}-`;
  const name = fs.existsSync(at(dir))
    ? fs.readdirSync(at(dir)).filter((n) => n.startsWith(prefix)).sort().at(-1) : null;
  return name ? { ...readJSON(`${dir}/${name}`), ref: `${dir}/${name}` } : null;
}

export function evidenceProblem(gate, id, taskHash) {
  const e = latestEvidence(gate, id);
  if (!e) return `${gate}: NOT_RUN`;
  if (e.result !== 'PASS') return `${gate}: ${e.result}`;
  if (e.sourceHash !== sourceHash()) return `${gate}: stale (source changed)`;
  if (e.configHash !== configHash()) return `${gate}: stale (config changed)`;
  if (taskHash && e.taskHash !== taskHash) return `${gate}: stale (task definition changed)`;
  return null;
}

export function gatesFor(task, state) {
  const risk = RISKS[Math.max(RISKS.indexOf(task.risk), RISKS.indexOf(state.tasks[task.id]?.minRisk ?? 'FAST'))];
  const policy = config().riskPolicies[risk] ?? fail(`no policy for risk ${risk}`);
  return { risk, checks: policy.checks, review: policy.review, qa: policy.qa || task.qa };
}

// A failed gate sends the task back for repair; beyond the limit it is BLOCKED.
export function repair(state, id, reason) {
  const t = state.tasks[id];
  state.lastResult = `${id}: ${reason}`;
  if (t.attempts >= config().retryLimit) {
    transition(state, id, 'BLOCKED', { blocker: `repair limit reached: ${reason}`, blockedHash: t.taskHash, nextAction: 'replan' });
  } else {
    transition(state, id, 'IN_PROGRESS', { attempts: t.attempts + 1, nextAction: `repair: ${reason}` });
  }
}

export function runCommand(command, timeoutMs, env = {}) {
  const started = Date.now();
  const r = spawnSync(command, {
    cwd: ROOT, shell: true, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  const timedOut = r.error?.code === 'ETIMEDOUT';
  return {
    command, exitCode: timedOut ? null : r.status, durationMs: Date.now() - started,
    result: !timedOut && r.status === 0 ? 'PASS' : 'FAIL', timedOut,
    output: `${r.stdout ?? ''}${r.stderr ?? ''}`,
  };
}

// Runs named project commands; a required but unconfigured command is NOT_RUN.
export function runChecks(names, label) {
  const { commands, commandTimeoutMs } = config();
  return names.map((name) => {
    const command = commands[name];
    if (!command) return { name, command: null, exitCode: null, durationMs: 0, result: 'NOT_RUN' };
    const { output, ...r } = runCommand(command, commandTimeoutMs);
    const log = `.factory/tmp/${label}-${name}.log`;
    writeAtomic(log, output);
    return { name, ...r, log };
  });
}

export function cli(main) {
  try { main(process.argv.slice(2)); } catch (e) {
    if (!(e instanceof FactoryError)) throw e;
    console.error(`factory: ${e.message}`);
    process.exit(1);
  }
}

// ---------- reviewer / QA reports (called only by the SubagentStop hook) ----------
const BLOCKING = ['CRITICAL', 'HIGH'];
const SEVERITY = [...BLOCKING, 'MEDIUM', 'LOW'];

export function extractReport(message = '') {
  const blocks = [...message.matchAll(/```json\s*\n([\s\S]*?)\n```/g)];
  if (!blocks.length) fail('report has no ```json block');
  try { return JSON.parse(blocks.at(-1)[1]); } catch { fail('report JSON is invalid'); }
}

// The verdict is computed here from the findings, never trusted from the report.
export function recordReport(gate, report) {
  const id = report.taskId ?? report.releaseId ?? fail('report needs taskId or releaseId');
  if (report.sourceHash !== sourceHash()) fail(`${gate} of ${id} looked at a different source revision; rerun it`);
  const issues = gate === 'review' ? report.findings : report.defects;
  if (!Array.isArray(issues)) fail(`${gate} report needs a findings/defects array`);
  for (const f of issues) if (!SEVERITY.includes(f.severity)) fail(`bad severity "${f.severity}"`);
  let pass = !issues.some((f) => BLOCKING.includes(f.severity)) && report.verdict === 'PASS';
  if (gate === 'qa') {
    const s = report.scenarios;
    pass &&= Array.isArray(s) && s.length > 0 && s.every((x) => x.result === 'PASS');
  }
  return mutate((state) => {
    const t = state.tasks[id];
    if (!report.releaseId) {
      const wanted = gate === 'review' ? 'REVIEWING' : 'QA';
      if (t?.status !== wanted) fail(`${id} is ${t?.status ?? 'unknown'}, not ${wanted}`);
    }
    const e = writeEvidence(gate, id, { result: pass ? 'PASS' : 'FAIL', taskHash: t?.taskHash, report });
    if (!t) return e;
    t.evidence.push(e.ref);
    state.lastResult = `${id}: ${gate} ${e.result}`;
    if (!pass) repair(state, id, `${gate} failed, see ${e.ref}`);
    else if (gate === 'review' && gatesFor(parseTasks().get(id), state).qa) transition(state, id, 'QA', { nextAction: 'run qa agent' });
    else t.nextAction = 'write handoff, commit, factory.mjs done';
    return e;
  });
}
