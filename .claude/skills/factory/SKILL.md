---
name: factory
description: Entry point of the software factory - bootstrap, run, continue, status, verify, release.
argument-hint: bootstrap | run | continue | status | verify <task> | release <id>
---
# factory
**Purpose:** orchestrate the SDLC. **Trigger:** `/factory <mode>`, mode = `$ARGUMENTS`.
**Inputs:** `.factory/state.json` (via CLI), `.factory/config.json`, docs listed below.
**Allowed:** code and tests, factory CLI, subagents, local commits. Push/deploy only within `branchPolicy` and `deployment`.

CLI: `F=node .factory/scripts/factory.mjs`, `V=node .factory/scripts/verify.mjs`.

## Modes
- **status:** run `$F status`, report. No agents.
- **bootstrap:** skill `planning`. Architect, then Task Manager. Present ONE report (architecture, backlog, risks, deployment plan, budget, permissions, branch policy) and stop. After the owner agrees: put project commands into config.json, then ask them to run `! $F approve`.
- **run:** the loop below until nothing is READY.
- **continue:** skill `memory` recovery, then run.
- **verify T:** `$F submit T` then `$V task T`.
- **release R:** skill `release`.

## Loop
1. `$F next`. NONE: report done or blockers, stop.
2. `$F start T`. Load context per skill `memory`.
3. Short plan (not for FAST). Implement. STRONG: tests first (skill `quality`).
4. Run relevant tests, `$F submit T`, `$V task T`. On FAIL the state returns to IN_PROGRESS or BLOCKED: diagnose with a new hypothesis.
5. If REVIEWING: `$F context T`, then agent `reviewer` with its output and the relevant contract paths. The hook records evidence; check `$F status`.
6. If QA: agent `qa` the same way.
7. Write `docs/handoffs/T.md` (skill `memory`), commit `T: summary`, `$F done T`, commit state and evidence as `T: record completion`.
8. Next task without asking.

## Failure
The CLI limits repairs (`retryLimit`) and blocks. For BLOCKED: architect if design-related, task-manager to replan, `$F unblock T`; meanwhile continue independent tasks. Timeout = failure.
Ask the owner only for items in `approvalPolicy.again`.

## Done
All tasks DONE and release verified, or every remaining task BLOCKED with a concrete question. Report in Ukrainian: task, stage, verification, blocking findings, next action.
