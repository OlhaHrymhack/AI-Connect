#!/usr/bin/env node
// Hook handler: prompt traceability and capture of reviewer/QA reports.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { at, loadState, recordReport, extractReport, sha } from '../../.factory/scripts/lib.mjs';

const redact = (text) => String(text)
  .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[REDACTED KEY]')
  .replace(/\b(sk-[\w-]{16,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[\w-]{10,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})\b/g, '[REDACTED]')
  .replace(/\b(password|passwd|secret|token|api[_-]?key)(\s*[=:]\s*)["']?[^\s"']{6,}/gi, '$1$2[REDACTED]');

const append = (rel, line) => {
  fs.mkdirSync(at(rel, '..'), { recursive: true });
  fs.appendFileSync(at(rel), line);
};
const save = (dir, id, header, body) => {
  fs.mkdirSync(at(dir), { recursive: true });
  const rel = `${dir}/${id}.md`;
  const meta = Object.entries(header).map(([k, v]) => `${k}: ${v}`).join('\n');
  fs.writeFileSync(at(rel), `---\n${meta}\n---\n\n${redact(body)}\n`, { flag: 'wx' });
  return rel;
};
const log = (entry) => append('.factory/prompts/invocations.jsonl', JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + '\n');
const stamp = () => `${new Date().toISOString().replace(/[-:.]/g, '')}-${crypto.randomBytes(2).toString('hex')}`;

// A subagent's final report may be in the last message or in its hand-back tool call.
function reportTexts(input) {
  const texts = [];
  const path = input.agent_transcript_path?.replace(/^~/, process.env.HOME);
  if (path && fs.existsSync(path)) {
    for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
      let msg;
      try { msg = JSON.parse(line).message; } catch { continue; }
      if (msg?.role !== 'assistant' || !Array.isArray(msg.content)) continue;
      for (const c of msg.content) {
        if (c.type === 'text') texts.push(c.text);
        if (c.type === 'tool_use' && /Handback/i.test(c.name)) texts.push(...Object.values(c.input).filter((v) => typeof v === 'string'));
      }
    }
  }
  if (input.last_assistant_message) texts.push(input.last_assistant_message);
  return texts;
}

export function handle(input) {
  const event = input.hook_event_name;
  const task = () => loadState().activeTask;

  if (event === 'UserPromptSubmit') {
    if ((input.prompt ?? '').length < 40) return;
    const id = `U-${stamp()}`;
    save('docs/prompts/user', id, { id, task: task() ?? 'none' }, input.prompt);
  } else if (event === 'PreToolUse' && input.tool_name === 'Agent') {
    const { prompt = '', subagent_type: role = 'general', model } = input.tool_input;
    const id = `P-${stamp()}`;
    const ref = save('docs/prompts/agents', id, { id, task: task() ?? 'none', role }, prompt);
    log({ event: 'invocation', promptId: id, toolUseId: input.tool_use_id, taskId: task(), role,
      model: model ?? 'agent default (sonnet)', prompt: ref, promptHash: sha(prompt),
      contextRefs: [...new Set(prompt.match(/(docs|\.factory)\/[\w./-]+/g) ?? [])] });
  } else if (event === 'PostToolUse' && input.tool_name === 'Agent') {
    const r = input.tool_response ?? {};
    log({ event: 'response', toolUseId: input.tool_use_id, agentId: r.agentId, outcome: r.status ?? 'unknown',
      model: r.resolvedModel, usageFinalRequestOnly: r.usage ?? null, durationMs: r.totalDurationMs ?? null });
  } else if (event === 'SubagentStop') {
    const role = input.agent_type;
    const entry = { event: 'stop', agentId: input.agent_id, role, taskId: task() };
    if (role !== 'reviewer' && role !== 'qa') return log(entry);
    try {
      const text = reportTexts(input).reverse().find((t) => t.includes('```json'));
      const e = recordReport(role === 'qa' ? 'qa' : 'review', extractReport(text));
      log({ ...entry, result: e.ref, outcome: e.result });
      return { systemMessage: `factory: ${role} evidence ${e.result} -> ${e.ref}` };
    } catch (err) {
      log({ ...entry, outcome: 'NOT_RECORDED', error: err.message });
      if (/report (has|JSON|needs)|bad severity/.test(err.message) && !input.stop_hook_active) {
        return { decision: 'block', reason: `Finish with a valid report: ${err.message}` };
      }
      return { systemMessage: `factory: ${role} report NOT recorded: ${err.message}` };
    }
  }
}

try {
  const out = handle(JSON.parse(fs.readFileSync(0, 'utf8')));
  if (out) console.log(JSON.stringify(out));
} catch (e) {
  console.error(`factory trace: ${e.message}`); // tracing never blocks work
  process.exit(1);
}
