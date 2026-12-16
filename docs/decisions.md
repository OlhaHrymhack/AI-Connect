# Architecture Decision Records

Append-only.

## ADR-001 (2026-12-16): Lean factory with deterministic control layer
- Context: autonomous SDLC with low token cost.
- Decision: one Sonnet session, four subagents, five skills, JSON state behind a Node CLI, evidence files, two hooks, native sandbox.
- Alternatives: external workflow engine, worktrees, parallel writers, database.
- Reasoning: owner's specification; simplest mechanisms that keep correctness and safety.
- Consequences: sequential execution; local enforcement is defence in depth, not a security boundary.
- Related tasks: factory Phase A.
