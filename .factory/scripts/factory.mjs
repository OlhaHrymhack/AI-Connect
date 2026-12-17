#!/usr/bin/env node
// State machine CLI. The only supported way to change .factory/state.json.
import fs from 'node:fs';
import * as F from './lib.mjs';

const USAGE = `usage: node .factory/scripts/factory.mjs <command>
  status                      current state (no agents needed)
  approve                     HUMAN ONLY: lock protected files and approve the backlog
  integrity                   check protected files against the approved hashes
  sync                        promote tasks whose dependencies are DONE
  next                        print the next READY task
  start <T>                   READY -> IN_PROGRESS
  submit <T>                  -> VERIFYING
  context <T>                 write the diff package for reviewer/QA
  done <T>                    complete (needs fresh evidence, handoff, commit)
  block <T> <reason>          -> BLOCKED
  unblock <T>                 -> BACKLOG (only after the task was replanned)
  recover                     where to resume after an interruption`;

const need = (v, what) => v ?? F.fail(`missing ${what}\n${USAGE}`);
const taskOf = (id) => F.parseTasks().get(need(id, 'task id')) ?? F.fail(`${id} is not defined in docs/TASKS.md`);
const print = (v) => console.log(typeof v === 'string' ? v : JSON.stringify(v, null, 2));

const commands = {
  status() {
    const s = F.loadState();
    print(F.renderNow(s).trim());
    const violations = s.approvedAt ? F.integrityViolations() : [];
    if (violations.length) print(`PROTECTED FILES CHANGED:\n${violations.join('\n')}`);
  },

  approve() {
    const tasks = F.parseTasks();
    if (!tasks.size) F.fail('backlog is empty');
    const bad = [...tasks.values()].flatMap((t) => F.readiness(t, tasks).map((p) => `${t.id}: ${p}`));
    if (bad.length) F.fail(`backlog is not ready:\n${bad.join('\n')}`);
    F.writeAtomic('.factory/integrity.json', JSON.stringify(F.protectedManifest(), null, 2) + '\n');
    F.mutate((s) => { s.approvedAt = new Date().toISOString(); F.sync(s, tasks); });
    print(`approved ${tasks.size} tasks; protected files locked`);
  },

  integrity() {
    const v = F.integrityViolations();
    if (v.length) F.fail(v.join('\n'));
    print('integrity ok');
  },

  sync() { F.mutate((s) => F.sync(s)); commands.status(); },

  next() {
    const t = F.mutate((s) => {
      F.sync(s);
      return s.activeTask ? F.parseTasks().get(s.activeTask) : F.nextTask(s);
    });
    print(t ? { id: t.id, title: t.title, risk: t.risk, qa: t.qa, deps: t.deps, status: F.loadState().tasks[t.id].status } : 'NONE');
  },

  start(id) {
    const task = taskOf(id);
    F.mutate((s) => {
      if (!s.approvedAt) F.fail('backlog is not approved');
      const v = F.integrityViolations();
      if (v.length) F.fail(v.join('\n'));
      if (s.activeTask) F.fail(`${s.activeTask} is still active; finish or block it first`);
      F.sync(s);
      const open = task.deps.filter((d) => s.tasks[d]?.status !== 'DONE');
      if (open.length) F.fail(`${id} depends on unfinished ${open.join(', ')}`);
      const prev = s.tasks[id].minRisk ?? 'FAST';
      const minRisk = F.RISKS[Math.max(F.RISKS.indexOf(prev), F.RISKS.indexOf(task.risk))];
      F.transition(s, id, 'IN_PROGRESS', { taskHash: task.hash, minRisk, baseRevision: s.tasks[id].baseRevision ?? F.headSha(), nextAction: 'implement, then submit' });
    });
    print(`${id} IN_PROGRESS`);
  },

  submit(id) {
    F.mutate((s) => { F.transition(s, need(id, 'task id'), 'VERIFYING', { nextAction: `verify.mjs task ${id}` }); });
    print(`${id} VERIFYING`);
  },

  context(id) {
    const task = taskOf(id);
    const t = F.loadState().tasks[id] ?? F.fail(`${id} has no state`);
    const base = t.baseRevision ?? 'HEAD';
    const exclude = [':(exclude)docs', ':(exclude).factory/evidence', ':(exclude).factory/state.json', ':(exclude).factory/prompts'];
    let diff = F.git('diff', base, '--', '.', ...exclude);
    const untracked = F.git('ls-files', '-o', '--exclude-standard', '-z').split('\0').filter((f) => f && F.isSource(f));
    for (const f of untracked) diff += `\n=== new file: ${f} ===\n${fs.readFileSync(F.at(f), 'utf8')}`;
    F.writeAtomic(`.factory/tmp/${id}.diff`, diff);
    const verify = F.latestEvidence('verify', id);
    print({ taskId: id, sourceHash: F.sourceHash(), diff: `.factory/tmp/${id}.diff`, task: `docs/TASKS.md (## ${id})`,
      verification: verify?.ref ?? 'NOT_RUN', gates: F.gatesFor(task, F.loadState()) });
  },

  done(id) {
    const task = taskOf(id);
    F.mutate((s) => {
      const t = s.tasks[id] ?? F.fail(`${id} has no state`);
      if (!F.TRANSITIONS[t.status].includes('DONE')) F.fail(`illegal transition ${id}: ${t.status} -> DONE`);
      const gates = F.gatesFor(task, s);
      const problems = [
        task.hash !== t.taskHash && 'task definition changed after start',
        F.evidenceProblem('verify', id, t.taskHash),
        gates.review && F.evidenceProblem('review', id, t.taskHash),
        gates.qa && F.evidenceProblem('qa', id, t.taskHash),
        ...F.integrityViolations(),
        !fs.existsSync(F.at(`docs/handoffs/${id}.md`)) && `handoff docs/handoffs/${id}.md is missing`,
        F.dirtySource().length && `uncommitted source changes: ${F.dirtySource().slice(0, 5).join(', ')}`,
        !F.git('log', '--format=%H', '-F', `--grep=${id}:`, `${t.baseRevision}..HEAD`).trim() && `no commit "${id}: ..." since start`,
      ].filter(Boolean);
      if (problems.length) F.fail(`cannot complete ${id}:\n- ${problems.join('\n- ')}`);
      F.transition(s, id, 'DONE', { commit: F.headSha(), nextAction: null });
      s.lastHandoff = `handoffs/${id}`;
      s.lastResult = `${id}: DONE`;
      F.sync(s);
    });
    print(`${id} DONE`);
  },

  block(id, ...reason) {
    if (!reason.length) F.fail('a blocker needs a reason');
    F.mutate((s) => { F.sync(s); F.transition(s, need(id, 'task id'), 'BLOCKED', { blocker: reason.join(' '), blockedHash: taskOf(id).hash, nextAction: 'replan' }); });
    print(`${id} BLOCKED`);
  },

  unblock(id) {
    const task = taskOf(id);
    F.mutate((s) => {
      if (s.tasks[id]?.blockedHash === task.hash) F.fail(`${id} was not replanned: change its definition with a new approach first`);
      F.transition(s, id, 'BACKLOG', { blocker: null, attempts: 0 });
      F.sync(s);
    });
    print(`${id} unblocked`);
  },

  recover() {
    const s = F.mutate((state) => { F.sync(state); return state; });
    const id = s.activeTask;
    const gate = (g) => F.evidenceProblem(g, id, s.tasks[id].taskHash) ?? `${g}: PASS (fresh)`;
    print({
      activeTask: id, status: id ? s.tasks[id].status : null,
      nextAction: id ? s.tasks[id].nextAction : F.nextTask(s) ? `start ${F.nextTask(s).id}` : 'nothing ready',
      evidence: id ? ['verify', 'review', 'qa'].map(gate) : [],
      uncommittedSource: F.dirtySource(),
      lastHandoff: s.lastHandoff ?? null,
      integrity: s.approvedAt ? F.integrityViolations() : ['not approved'],
    });
  },
};

F.cli(([name, ...args]) => {
  if (!Object.hasOwn(commands, name ?? '')) F.fail(USAGE);
  commands[name](...args);
});
