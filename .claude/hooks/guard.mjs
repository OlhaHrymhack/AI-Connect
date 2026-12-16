#!/usr/bin/env node
// PreToolUse guard for critical invariants. Defence in depth, not a security boundary:
// Bash matching is heuristic (see README "Limitations").
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(process.env.FACTORY_ROOT || path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'));
const SECRET = /(^|[\/\s'"=<])(\.env(?!\.example)(\.[\w-]+)?|[\w.-]*\.(pem|p12|pfx|key)|id_(rsa|ed25519|ecdsa)|\.npmrc|\.netrc|credentials(\.json)?|\.ssh\/|\.aws\/)(?=$|[\s'"\/;|&)>])/i;
const RUNTIME = ['.factory/state.json', '.factory/evidence', '.factory/integrity.json', '.factory/prompts/invocations.jsonl', 'docs/prompts/user', 'docs/prompts/agents'];
const APPEND_ONLY = ['docs/decisions.md', 'docs/lessons.md'];
const WRITERS = {
  reviewer: () => false,
  architect: (f) => f.startsWith('docs/') && f !== 'docs/SPEC.md',
  'task-manager': (f) => f === 'docs/TASKS.md',
  qa: (f) => /^(tests\/e2e|e2e|\.factory\/tmp)\//.test(f),
};

const under = (f, list) => list.some((p) => f === p || f.startsWith(`${p}/`));

function check(input, root = ROOT) {
  const { tool_name: tool, tool_input: args = {}, agent_type: role } = input;
  const locked = fs.existsSync(path.join(root, '.factory/integrity.json'));
  const { protectedPaths, maxAgentRunsPerTask } = JSON.parse(fs.readFileSync(path.join(root, '.factory/config.json'), 'utf8'));

  // Anti-loop: a role may run only so many times for one task.
  if (tool === 'Agent') {
    const read = (rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), 'utf8') : '');
    const task = JSON.parse(read('.factory/state.json') || '{}').activeTask;
    if (!task) return null;
    const runs = read('.factory/prompts/invocations.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l))
      .filter((e) => e.event === 'invocation' && e.taskId === task && e.role === (args.subagent_type ?? 'general')).length;
    return runs >= maxAgentRunsPerTask
      ? `${args.subagent_type ?? 'general'} already ran ${runs} times for ${task}; do not retry, block the task with the reason`
      : null;
  }

  if (tool === 'Bash') {
    const cmd = args.command ?? '';
    if (role === 'reviewer') return 'reviewer is read-only';
    if (SECRET.test(cmd)) return 'command touches a secret file';
    if (/factory\.mjs['"]?\s+approve/.test(cmd)) return 'approval is a human action: run it yourself with "! node .factory/scripts/factory.mjs approve"';
    if (/\bgit\b[^;&|]*\bpush\b[^;&|]*(\s--force(-with-lease)?\b|\s-f\b|\s\+\S)/.test(cmd)) return 'force push is forbidden';
    if (/\bgit\b[^;&|]*--no-verify/.test(cmd)) return 'bypassing checks (--no-verify) is forbidden';
    if (/(lib\.mjs|trace\.mjs)/.test(cmd) && /\b(node|import|require)\b/.test(cmd)) return 'use factory.mjs / verify.mjs, not internal modules';
    const mutates = /(>|\btee\b|\brm\b|\bmv\b|\bcp\b|\btruncate\b|\bsed\b[^;|]*\s-i|writeFile|appendFile|\bgit\s+(checkout|restore)\b)/;
    const guarded = [...RUNTIME, ...APPEND_ONLY, ...(locked ? protectedPaths : [])];
    for (const segment of cmd.split(/&&|\|\||;|\n/)) {
      const hit = mutates.test(segment.replace(/2>&1|>\s*\/dev\/null/g, '')) && guarded.find((p) => segment.includes(p));
      if (hit) return `shell write to controlled path ${hit}`;
    }
    return null;
  }

  const target = args.file_path ?? args.notebook_path ?? args.path;
  if (!target) return null;
  if (SECRET.test(` ${target}`) || (args.glob && SECRET.test(` ${args.glob}`))) return 'secret files must not be read or written';
  if (!['Edit', 'Write', 'NotebookEdit'].includes(tool)) return null;

  const file = path.relative(root, path.resolve(root, target));
  if (file.startsWith('..')) return null; // outside the project: left to permissions and sandbox
  if (Object.hasOwn(WRITERS, role ?? '') && !WRITERS[role](file)) return `${role} may not write ${file}`;
  if (under(file, RUNTIME)) return `${file} is written only by factory scripts`;
  if (locked && under(file, protectedPaths)) return `${file} is protected; changing it needs human approval`;
  if (under(file, APPEND_ONLY)) {
    const abs = path.join(root, file);
    const old = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    const next = tool === 'Write' ? args.content ?? '' : old.replace(args.old_string ?? '', () => args.new_string ?? '');
    if (!next.startsWith(old)) return `${file} is append-only: add new entries at the end`;
  }
  return null;
}

try {
  const reason = check(JSON.parse(fs.readFileSync(0, 'utf8')));
  if (reason) { console.error(`factory guard: ${reason}`); process.exit(2); }
} catch (e) {
  console.error(`factory guard failed closed: ${e.message}`);
  process.exit(2);
}
