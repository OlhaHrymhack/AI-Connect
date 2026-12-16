---
name: memory
description: Progressive context loading, handoffs, ADR and lessons, session recovery, prompt traceability.
---
# memory
**Trigger:** task start, task end, after compaction or restart.

## Load (only this)
`factory.mjs status` → docs/project.md → docs/now.md → the task section in TASKS.md → relevant SPEC and ARCHITECTURE parts → handoffs of dependencies → matching ADRs/lessons (grep, do not read all) → needed code. Never load prompt history, evidence or logs unless investigating.

## Recovery
1. `factory.mjs recover`. 2. Check `git status`. 3. Trust only fresh evidence; an unfinished operation is not successful until its result is checked. 4. Read the last handoff. 5. Do nextAction; do not redo finished stages.

## Write
- `docs/handoffs/T.md`, under 30 lines: task, behavior, changed modules, contracts, decisions, verification refs, known limitations, info for dependent tasks. Link with `[[TASKS#T-001]]`, `[[decisions]]`.
- `docs/lessons.md` (append only, only reusable knowledge): problem, root cause, solution, prevention, task, evidence.
- `docs/now.md` is generated; never edit.

## Prompts
Hooks record user prompts (docs/prompts/user), agent prompts (docs/prompts/agents) and metadata (.factory/prompts/invocations.jsonl). Do not edit them. A prompt worth reusing goes to `docs/prompts/reusable/<name>-vN.md` with a `previous:` link; a significant failed prompt gets a lesson linking its Prompt ID and the improved version.

**Done when:** a fresh session could continue from files alone.
