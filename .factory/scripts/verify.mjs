#!/usr/bin/env node
// Quality gates. Evidence is produced only from real command execution.
import fs from 'node:fs';
import * as F from './lib.mjs';

const USAGE = `usage: node .factory/scripts/verify.mjs <command>
  task <T>         implementation gate for a task in VERIFYING
  release <R>      release readiness gate
  deploy <R>       deploy a release that passed the gate, then verify it
  ci               integrity + selftests + configured project checks (no state change)`;

const summary = (checks) => checks.map((c) => `${c.name}=${c.result}`).join(' ') || 'no checks';
const TEST_FILE = /(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$/;

function verifyTask(id) {
  const task = F.parseTasks().get(id) ?? F.fail(`${id} is not defined`);
  const t = F.loadState().tasks[id];
  if (t?.status !== 'VERIFYING') F.fail(`${id} is ${t?.status ?? 'unknown'}, not VERIFYING`);
  if (task.hash !== t.taskHash) F.fail('task definition changed after start; block and replan');

  const gates = F.gatesFor(task, F.loadState());
  const before = F.sourceHash();
  const checks = F.runChecks(gates.checks, id);
  const violations = F.integrityViolations();
  const deletedTests = F.git('diff', '--name-only', '--diff-filter=D', t.baseRevision).split('\n').filter((f) => TEST_FILE.test(f));
  if (F.sourceHash() !== before) violations.push('checks modified source files');
  const pass = checks.every((c) => c.result === 'PASS') && !violations.length && !deletedTests.length;

  const e = F.mutate((s) => {
    const ev = F.writeEvidence('verify', id, { result: pass ? 'PASS' : 'FAIL', taskHash: t.taskHash, risk: gates.risk, checks, violations, deletedTests });
    s.tasks[id].evidence.push(ev.ref);
    s.lastResult = `${id}: verify ${ev.result} (${summary(checks)})`;
    if (!pass) F.repair(s, id, `verify failed: ${summary(checks)} ${[...violations, ...deletedTests.map((f) => `deleted test ${f}`)].join('; ')}`.trim());
    else if (gates.review) F.transition(s, id, 'REVIEWING', { nextAction: 'run reviewer agent' });
    else if (gates.qa) F.transition(s, id, 'QA', { nextAction: 'run qa agent' });
    else s.tasks[id].nextAction = 'write handoff, commit, factory.mjs done';
    return ev;
  });
  console.log(`${e.result} ${summary(checks)}\nevidence: ${e.ref}\nstate: ${F.loadState().tasks[id].status}`);
  if (!pass) process.exit(1);
}

function releaseProblems(id) {
  const cfg = F.config();
  const state = F.loadState();
  const tasks = F.parseTasks();
  return [
    !tasks.size && 'backlog is empty',
    ...[...tasks.keys()].filter((t) => state.tasks[t]?.status !== 'DONE').map((t) => `${t} is not DONE`),
    ...F.integrityViolations(),
    F.dirtySource().length && 'uncommitted source changes',
    !cfg.deployment.target && 'deployment target is not configured',
    ...['deploy', 'healthcheck', 'smoke'].filter((k) => !cfg.deployment[k]).map((k) => `deployment.${k} is not configured`),
    F.evidenceProblem('qa', id),
  ].filter(Boolean);
}

function release(id) {
  const checks = F.runChecks(F.config().releaseChecks, id);
  const problems = releaseProblems(id);
  const pass = !problems.length && checks.every((c) => c.result === 'PASS');
  const e = F.writeEvidence('release', id, { result: pass ? 'PASS' : 'FAIL', checks, problems });
  console.log(`${e.result} ${summary(checks)}${problems.map((p) => `\n- ${p}`).join('')}\nevidence: ${e.ref}`);
  if (!pass) process.exit(1);
}

function deploy(id) {
  const gate = F.evidenceProblem('release', id) ?? F.integrityViolations()[0] ?? (F.dirtySource().length ? 'uncommitted source changes' : null);
  if (gate) F.fail(`deployment refused: ${gate}`);
  const { deployment, commandTimeoutMs } = F.config();
  const env = { RELEASE_ID: id, DEPLOY_SHA: F.headSha() };
  const step = (name) => {
    const { output, ...r } = F.runCommand(deployment[name], commandTimeoutMs, env);
    F.writeAtomic(`.factory/tmp/${id}-${name}.log`, output);
    return { name, ...r };
  };
  const steps = [step('deploy')];
  if (steps[0].result === 'PASS') for (const n of ['healthcheck', 'smoke']) steps.push(step(n));
  const ok = steps.every((s) => s.result === 'PASS');
  let status = ok ? 'DEPLOYED' : 'FAILED';
  if (!ok && deployment.rollback) {
    steps.push(step('rollback'));
    if (steps.at(-1).result === 'PASS') status = 'ROLLED_BACK';
  }
  const e = F.writeEvidence('deploy', id, { result: ok ? 'PASS' : 'FAIL', status, target: deployment.target, url: deployment.url ?? null, steps });
  const report = F.at('docs/RELEASE_REPORT.md');
  fs.appendFileSync(report, `\n## ${id} — ${status}\n- Commit: ${env.DEPLOY_SHA}\n- Target: ${deployment.target}\n- URL: ${deployment.url ?? 'n/a'}\n- Steps: ${summary(steps)}\n- Evidence: \`${e.ref}\`\n- Time: ${e.timestamp}\n`);
  console.log(`${status} ${summary(steps)}\nevidence: ${e.ref}`);
  if (!ok) process.exit(1);
}

function ci() {
  const cfg = F.config();
  const problems = fs.existsSync(F.at('.factory/integrity.json')) ? F.integrityViolations() : [];
  const names = ['selftest', ...cfg.releaseChecks.filter((n) => cfg.commands[n])];
  const checks = F.runChecks(names, 'ci');
  console.log(`${summary(checks)}${problems.map((p) => `\n- ${p}`).join('')}`);
  if (problems.length || checks.some((c) => c.result !== 'PASS')) process.exit(1);
}

const commands = { task: verifyTask, release, deploy, ci };
F.cli(([name, id]) => {
  if (!Object.hasOwn(commands, name ?? '') || (name !== 'ci' && !id)) F.fail(USAGE);
  commands[name](id);
});
