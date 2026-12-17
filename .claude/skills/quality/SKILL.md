---
name: quality
description: TDD policy, tests, verification gates, independent review, QA and evidence rules.
---
# quality
**Trigger:** implementing, testing, reviewing, QA. **Inputs:** task definition, config.json, diff.

## Testing
- STRONG logic: RED, GREEN, REFACTOR. No artificial TDD for simple UI.
- TypeScript: Vitest (unit, integration), Playwright (E2E), strict TS, ESLint, production build.
- LLM calls are mocked; test schema validation, timeout, cancel, retry, prompt injection. Live evals only within budget and separate.
- While developing run only relevant tests; full suite before release.

## Gates
1 readiness (`approve`/`start`) · 2 verify (`verify.mjs task`) · 3 review (hook) · 4 QA (hook) · 5 completion (`factory.mjs done`) · 6 release · 7 post-deploy (`verify.mjs release|deploy`).

## Evidence
Created only by scripts and hooks in `.factory/evidence/`. Never edit it, never claim an unrun check: it is NOT_RUN. Any source, config or task change makes it stale.

## Never
Delete failing tests, weaken assertions or acceptance criteria, edit verdicts, bypass a gate.

**Failure:** read `.factory/tmp/<task>-<check>.log` (tail only), fix the cause, rerun.
**Done when:** all gates required by the risk tier have fresh PASS. MEDIUM/LOW findings are fixed or listed as known limitations in the handoff.
