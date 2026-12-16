---
name: planning
description: Requirements analysis, architecture planning, task decomposition, risk classification and replanning.
---
# planning
**Trigger:** bootstrap, architectural change, blocked task. **Inputs:** docs/SPEC.md, existing docs, repository layout.
**Allowed:** edit docs only (roles: agents/architect.md, agents/task-manager.md).

## Steps
1. List ambiguities in SPEC; never silently invent requirements.
2. Architecture: smallest design meeting functional and non-functional requirements. Each significant choice is an ADR in docs/decisions.md (ID, date, context, decision, alternatives, reasoning, consequences, related tasks). Append only; supersede by a new ADR.
3. Backlog: format in docs/TASKS.md. Acceptance criteria must be observable and testable.
4. Risk: FAST (styling, docs, trivial local), BALANCED (components, endpoints, state, ordinary logic), STRONG (auth, security, AI tool execution, WebSocket/WebRTC, concurrency, external integrations, migrations, architecture). When in doubt, higher. Never lower to skip gates.
5. `QA: required` on the last task of each functional block.
6. Dependencies: acyclic, only real ones, so independent work can continue.

**Outputs:** ARCHITECTURE.md, project.md, TASKS.md, ADRs, deployment plan, product Definition of Done.
**Failure:** contradictory or missing requirements go into the report as questions.
**Done when:** every task passes readiness (all sections filled).
