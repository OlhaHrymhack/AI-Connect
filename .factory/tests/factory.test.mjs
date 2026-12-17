// Factory selftests: temporary git fixtures, fake project commands, mock deploy adapter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const task = (id, { risk = 'BALANCED', deps = 'none', priority = 1, qa = 'no', ac = 'works' } = {}) => `
## ${id}: task ${id}
- Priority: ${priority}
- Risk: ${risk}
- Depends on: ${deps}
- QA: ${qa}
${['Goal', 'Context', 'Scope', 'Out of scope', 'Acceptance criteria', 'Implementation constraints', 'Test strategy', 'Definition of Done']
    .map((s) => `### ${s}\n${s === 'Acceptance criteria' ? ac : 'x'}`).join('\n')}
`;

function fixture(tasks = [task('T-001')], { approve = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-'));
  const write = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  };
  const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
  for (const f of ['.factory/scripts', '.claude/hooks', '.gitignore']) fs.cpSync(path.join(REPO, f), path.join(dir, f), { recursive: true });

  const cfg = JSON.parse(fs.readFileSync(path.join(REPO, '.factory/config.json'), 'utf8'));
  const ok = (flag) => `test ! -f ${flag}`;
  Object.assign(cfg.commands, { typecheck: 'true', lint: 'true', test: ok('FAIL_TEST'), build: 'true', security: 'true', e2e: 'true' });
  cfg.deployment = { target: 'mock', url: 'https://mock.invalid', deploy: 'touch .factory/tmp/deployed', healthcheck: 'true',
    smoke: ok('FAIL_SMOKE'), rollback: 'touch .factory/tmp/rolled-back' };
  cfg.protectedPaths = ['.factory/config.json', '.factory/scripts', '.claude/hooks', 'docs/SPEC.md'];
  write('.factory/config.json', JSON.stringify(cfg));
  write('.gitignore', read('.gitignore') + 'FAIL_*\n');
  write('docs/TASKS.md', tasks.join('\n'));
  write('docs/SPEC.md', 'spec\n');
  write('docs/RELEASE_REPORT.md', '# r\n');
  write('src/app.js', 'export const a = 1;\n');
  write('tests/app.test.js', 'assert(1)\n');

  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 't@example.invalid'); git('config', 'user.name', 'selftest'); git('config', 'commit.gpgsign', 'false');
  const commit = (msg) => { git('add', '-A'); git('commit', '-qm', msg, '--allow-empty'); };
  commit('init');

  const run = (script, args, input) => {
    const r = spawnSync('node', [path.join(dir, script), ...args], { cwd: dir, encoding: 'utf8', input, env: { ...process.env, FACTORY_ROOT: dir, HOME: dir } });
    return { code: r.status, out: r.stdout + r.stderr, stdout: r.stdout };
  };
  const F = (...a) => run('.factory/scripts/factory.mjs', a);
  const V = (...a) => run('.factory/scripts/verify.mjs', a);
  const hook = (name, payload) => run(`.claude/hooks/${name}.mjs`, [], JSON.stringify(payload));
  const ok_ = (r) => { assert.equal(r.code, 0, r.out); return r; };
  if (approve) ok_(F('approve'));
  const state = () => JSON.parse(read('.factory/state.json'));
  const status = (id) => state().tasks[id].status;
  const hashNow = (id) => JSON.parse(ok_(F('context', id)).stdout).sourceHash;
  const report = (role, body) => hook('trace', { hook_event_name: 'SubagentStop', agent_type: role, agent_id: 'a',
    last_assistant_message: '```json\n' + JSON.stringify(body) + '\n```' });
  const review = (id, findings = [], extra = {}) => report('reviewer', { taskId: id, sourceHash: hashNow(id), verdict: 'PASS', findings, ...extra });
  const qa = (key, id, sourceHash, result = 'PASS') => report('qa', { [key]: id, sourceHash, verdict: 'PASS', defects: [],
    scenarios: [{ name: 's', expected: 'e', actual: 'a', result }] });
  const toReview = (id) => { ok_(F('start', id)); write(`src/${id}.js`, 'export {}\n'); ok_(F('submit', id)); ok_(V('task', id)); };
  const finish = (id) => { write(`docs/handoffs/${id}.md`, 'handoff\n'); commit(`${id}: change`); return F('done', id); };
  const complete = (id) => { toReview(id); review(id); ok_(finish(id)); };
  return { dir, write, read, git, commit, F, V, hook, ok: ok_, state, status, hashNow, review, qa, toReview, finish, complete };
}

test('1-2 picks the highest-priority READY task and resolves dependencies', () => {
  const f = fixture([task('T-001', { priority: 2 }), task('T-002', { priority: 1, deps: 'T-001' }), task('T-003', { priority: 3 })]);
  assert.match(f.F('next').out, /"id": "T-001"/);
  assert.equal(f.status('T-002'), 'BACKLOG');
  assert.match(f.F('start', 'T-002').out, /depends on unfinished T-001/);
  f.complete('T-001');
  assert.equal(f.status('T-002'), 'READY');
  assert.match(f.F('next').out, /"id": "T-002"/);
});

test('readiness gate rejects incomplete and cyclic backlogs', () => {
  const f = fixture([task('T-001', { ac: '' }), task('T-002', { deps: 'T-003' }), task('T-003', { deps: 'T-002' })], { approve: false });
  const r = f.F('approve');
  assert.equal(r.code, 1);
  assert.match(r.out, /missing section "Acceptance criteria"/);
  assert.match(r.out, /dependency cycle/);
});

test('3-4 rejects illegal transitions and DONE without evidence', () => {
  const f = fixture();
  assert.match(f.F('submit', 'T-001').out, /illegal transition/);
  assert.match(f.F('done', 'T-001').out, /illegal transition/);
  f.ok(f.F('start', 'T-001'));
  f.ok(f.F('submit', 'T-001'));
  const r = f.finish('T-001');
  assert.equal(r.code, 1);
  assert.match(r.out, /verify: NOT_RUN/);
  assert.match(r.out, /review: NOT_RUN/);
});

test('start is refused before approval', () => {
  const f = fixture(undefined, { approve: false });
  assert.match(f.F('start', 'T-001').out, /not approved/);
});

test('5+10+11 failed tests block completion; repair limit leads to BLOCKED', () => {
  const f = fixture();
  f.ok(f.F('start', 'T-001'));
  f.write('FAIL_TEST', '');
  for (const attempts of [1, 2]) {
    f.ok(f.F('submit', 'T-001'));
    assert.equal(f.V('task', 'T-001').code, 1);
    assert.equal(f.status('T-001'), 'IN_PROGRESS');
    assert.equal(f.state().tasks['T-001'].attempts, attempts);
  }
  f.ok(f.F('submit', 'T-001'));
  f.V('task', 'T-001');
  assert.equal(f.status('T-001'), 'BLOCKED');
  assert.match(f.F('unblock', 'T-001').out, /not replanned/);
  f.write('docs/TASKS.md', task('T-001', { ac: 'works, via a new approach' }));
  f.ok(f.F('unblock', 'T-001'));
  assert.equal(f.status('T-001'), 'READY');
});

test('an unconfigured required command is NOT_RUN and fails the gate', () => {
  const f = fixture(undefined, { approve: false });
  const cfg = JSON.parse(f.read('.factory/config.json'));
  cfg.commands.lint = null;
  f.write('.factory/config.json', JSON.stringify(cfg));
  f.ok(f.F('approve'));
  f.commit('cfg');
  f.ok(f.F('start', 'T-001'));
  f.ok(f.F('submit', 'T-001'));
  const r = f.V('task', 'T-001');
  assert.equal(r.code, 1);
  assert.match(r.out, /lint=NOT_RUN/);
});

test('6-7 failed review and blocking security finding block completion', () => {
  for (const severity of ['HIGH', 'CRITICAL']) {
    const f = fixture();
    f.toReview('T-001');
    // the reviewer says PASS, but the finding wins
    f.review('T-001', [{ severity, file: 'src/T-001.js', explanation: 'injection', fix: 'x' }]);
    assert.equal(f.status('T-001'), 'IN_PROGRESS');
    assert.equal(f.finish('T-001').code, 1);
  }
});

test('a review of another revision is not recorded', () => {
  const f = fixture();
  f.toReview('T-001');
  const r = f.review('T-001', [], { sourceHash: 'deadbeefdeadbeef' });
  assert.match(r.out, /NOT recorded/);
  assert.equal(f.status('T-001'), 'REVIEWING');
});

test('report is read from the subagent hand-back in its transcript', () => {
  const f = fixture();
  f.toReview('T-001');
  const body = { taskId: 'T-001', sourceHash: f.hashNow('T-001'), verdict: 'PASS', findings: [] };
  f.write('.factory/tmp/agent.jsonl', JSON.stringify({ message: { role: 'assistant', content: [
    { type: 'tool_use', name: 'SubagentHandback', input: { report: '```json\n' + JSON.stringify(body) + '\n```' } }] } }) + '\n');
  f.ok(f.hook('trace', { hook_event_name: 'SubagentStop', agent_type: 'reviewer', agent_id: 'a',
    agent_transcript_path: path.join(f.dir, '.factory/tmp/agent.jsonl'), last_assistant_message: 'sent' }));
  f.ok(f.finish('T-001'));
});

test('8-9 changing code or tests invalidates evidence', () => {
  for (const file of ['src/app.js', 'tests/app.test.js']) {
    const f = fixture();
    f.toReview('T-001');
    f.review('T-001');
    f.write(file, 'changed\n');
    const r = f.finish('T-001');
    assert.match(r.out, /verify: stale \(source changed\)/);
    assert.match(r.out, /review: stale \(source changed\)/);
  }
});

test('deleting a test fails verification', () => {
  const f = fixture();
  f.ok(f.F('start', 'T-001'));
  fs.rmSync(path.join(f.dir, 'tests/app.test.js'));
  f.ok(f.F('submit', 'T-001'));
  assert.equal(f.V('task', 'T-001').code, 1);
});

test('completion requires a commit, handoff and unchanged criteria', () => {
  const f = fixture();
  f.toReview('T-001');
  f.review('T-001');
  assert.match(f.F('done', 'T-001').out, /handoff .* missing[\s\S]*uncommitted source/);
  f.write('docs/TASKS.md', task('T-001', { ac: 'weaker' }));
  assert.match(f.finish('T-001').out, /task definition changed/);
});

test('risk cannot be lowered to skip review', () => {
  const f = fixture([task('T-001', { risk: 'STRONG' })]);
  f.ok(f.F('start', 'T-001'));
  f.ok(f.F('block', 'T-001', 'why'));
  f.write('docs/TASKS.md', task('T-001', { risk: 'FAST' }));
  f.ok(f.F('unblock', 'T-001'));
  f.ok(f.F('start', 'T-001'));
  assert.equal(JSON.parse(f.F('context', 'T-001').stdout).gates.risk, 'STRONG');
});

test('12 independent tasks continue while one is blocked', () => {
  const f = fixture([task('T-001'), task('T-002', { priority: 2, deps: 'T-001' }), task('T-003', { priority: 3 })]);
  f.ok(f.F('block', 'T-001', 'missing credentials'));
  assert.match(f.F('next').out, /"id": "T-003"/);
  f.complete('T-003');
  assert.equal(f.status('T-002'), 'BACKLOG');
});

test('13 recovery reports the active stage and evidence freshness', () => {
  const f = fixture();
  f.toReview('T-001');
  const before = f.F('recover').stdout;
  assert.match(before, /"status": "REVIEWING"/);
  assert.match(before, /verify: PASS \(fresh\)/);
  assert.match(before, /review: NOT_RUN/);
  f.write('src/app.js', 'interrupted edit\n');
  assert.match(f.F('recover').stdout, /verify: stale/);
});

test('14 changes to protected artifacts are detected and block completion', () => {
  const f = fixture();
  f.toReview('T-001');
  f.review('T-001');
  f.write('docs/SPEC.md', 'rewritten requirements\n');
  assert.match(f.F('integrity').out, /docs\/SPEC\.md modified/);
  assert.match(f.finish('T-001').out, /SPEC\.md modified/);
});

test('anti-loop: a role cannot be rerun endlessly for one task', () => {
  const f = fixture();
  f.ok(f.F('start', 'T-001'));
  const call = { tool_name: 'Agent', tool_input: { subagent_type: 'reviewer', prompt: 'review' } };
  const { maxAgentRunsPerTask } = JSON.parse(f.read('.factory/config.json'));
  assert.ok(Number.isSafeInteger(maxAgentRunsPerTask) && maxAgentRunsPerTask > 0);
  for (let i = 0; i < maxAgentRunsPerTask; i++) {
    f.ok(f.hook('guard', call));
    f.ok(f.hook('trace', { hook_event_name: 'PreToolUse', tool_use_id: `t${i}`, ...call }));
  }
  assert.equal(f.hook('guard', call).code, 2);
  assert.equal(f.hook('guard', { ...call, tool_input: { subagent_type: 'qa' } }).code, 0);
});

test('15 guard: secrets, protected files, append-only docs, forbidden commands, role limits', () => {
  const f = fixture();
  f.write('docs/decisions.md', 'ADR-1\n');
  const decide = (tool_name, tool_input, agent_type) => f.hook('guard', { tool_name, tool_input, agent_type }).code;
  const file = (p) => path.join(f.dir, p);
  const denied = [
    ['Read', { file_path: file('.env') }],
    ['Read', { file_path: file('config/.env.production') }],
    ['Bash', { command: 'cat .env.local' }],
    ['Bash', { command: 'cat ~/.ssh/id_rsa' }],
    ['Edit', { file_path: file('.factory/state.json'), old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: file('.factory/evidence/tasks/x.json'), content: '{}' }],
    ['Write', { file_path: file('docs/SPEC.md'), content: 'x' }],
    ['Write', { file_path: file('docs/decisions.md'), content: 'rewritten' }],
    ['Edit', { file_path: file('docs/decisions.md'), old_string: 'ADR-1', new_string: 'ADR-2' }],
    ['Bash', { command: 'echo {} > .factory/state.json' }],
    ['Bash', { command: 'sed -i s/a/b/ .factory/config.json' }],
    ['Bash', { command: 'git push --force origin main' }],
    ['Bash', { command: 'git commit --no-verify -m x' }],
    ['Bash', { command: 'node .factory/scripts/factory.mjs approve' }],
    ['Write', { file_path: file('src/app.js'), content: 'x' }, 'reviewer'],
    ['Write', { file_path: file('src/app.js'), content: 'x' }, 'qa'],
    ['Write', { file_path: file('src/app.js'), content: 'x' }, 'architect'],
  ];
  for (const [t, i, a] of denied) assert.equal(decide(t, i, a), 2, `should deny ${JSON.stringify([t, i, a])}`);
  const allowed = [
    ['Read', { file_path: file('.env.example') }],
    ['Read', { file_path: file('.factory/state.json') }],
    ['Bash', { command: 'git status && cat .factory/state.json' }],
    ['Bash', { command: 'node .factory/scripts/factory.mjs status 2>&1' }],
    ['Write', { file_path: file('src/app.js'), content: 'x' }],
    ['Write', { file_path: file('tests/e2e/a.spec.js'), content: 'x' }, 'qa'],
    ['Edit', { file_path: file('docs/decisions.md'), old_string: 'ADR-1\n', new_string: 'ADR-1\nADR-2\n' }],
  ];
  for (const [t, i, a] of allowed) assert.equal(decide(t, i, a), 0, `should allow ${JSON.stringify([t, i, a])}`);
  f.write('.factory/config.json', 'broken');
  assert.equal(decide('Bash', { command: 'ls' }), 2, 'guard fails closed');
});

function released(extra = () => {}) {
  const f = fixture();
  f.complete('T-001');
  extra(f);
  f.commit('T-001: record completion');
  f.qa('releaseId', 'R1', f.hashNow('T-001'));
  return f;
}

test('16 a failed release gate forbids deployment', () => {
  const f = fixture();
  assert.match(f.V('release', 'R1').out, /T-001 is not DONE/);
  const r = f.V('deploy', 'R1');
  assert.match(r.out, /deployment refused/);
  assert.ok(!fs.existsSync(path.join(f.dir, '.factory/tmp/deployed')));

  const noQa = fixture();
  noQa.complete('T-001');
  noQa.commit('T-001: record');
  assert.match(noQa.V('release', 'R1').out, /qa: NOT_RUN/);
  noQa.qa('releaseId', 'R1', noQa.hashNow('T-001'), 'NOT_RUN');
  assert.match(noQa.V('release', 'R1').out, /qa: FAIL/);
});

test('release passes, deploys, and evidence goes stale after a change', () => {
  const f = released();
  f.ok(f.V('release', 'R1'));
  assert.match(f.ok(f.V('deploy', 'R1')).out, /^DEPLOYED/);
  f.write('src/app.js', 'new\n');
  f.commit('later');
  assert.match(f.V('deploy', 'R1').out, /stale/);
});

test('17 failed post-deployment checks roll back and are not reported as success', () => {
  const f = released();
  f.ok(f.V('release', 'R1'));
  f.write('FAIL_SMOKE', '');
  const r = f.V('deploy', 'R1');
  assert.equal(r.code, 1);
  assert.match(r.out, /^ROLLED_BACK/);
  assert.match(f.read('docs/RELEASE_REPORT.md'), /R1 — ROLLED_BACK/);
});

test('18 task status lives only in state.json', () => {
  const f = fixture();
  f.complete('T-001');
  assert.doesNotMatch(f.read('docs/TASKS.md'), /\b(DONE|IN_PROGRESS|REVIEWING)\b/);
  assert.ok(f.read('docs/now.md').split('\n').length <= 40);
  const tasks = fs.readFileSync(path.join(REPO, 'docs/TASKS.md'), 'utf8');
  assert.doesNotMatch(tasks, /^\s*(- )?\**Status\**\s*:/im); // no status field per task
});

test('prompt tracing records metadata and redacts secrets', () => {
  const f = fixture();
  f.ok(f.hook('trace', { hook_event_name: 'UserPromptSubmit', prompt: 'please use token=abcdef123456 for the deployment of the app' }));
  const dir = path.join(f.dir, 'docs/prompts/user');
  const saved = fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8');
  assert.match(saved, /REDACTED/);
  assert.doesNotMatch(saved, /abcdef123456/);
  f.ok(f.hook('trace', { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 't1', tool_input: { prompt: 'read docs/SPEC.md', subagent_type: 'architect' } }));
  f.ok(f.hook('trace', { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 't1', tool_response: { status: 'completed', agentId: 'a' } }));
  const lines = f.read('.factory/prompts/invocations.jsonl').trim().split('\n').map(JSON.parse);
  assert.deepEqual(lines.map((l) => l.event), ['invocation', 'response']);
  assert.deepEqual(lines[0].contextRefs, ['docs/SPEC.md']);
});
