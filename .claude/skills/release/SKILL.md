---
name: release
description: CI/CD, release readiness, deployment, post-deployment checks, rollback and delivery report.
---
# release
**Trigger:** `/factory release <id>`. **Inputs:** approved `deployment` and `releaseChecks` in config.json, all tasks DONE, credentials injected by the platform (never read them).

## Steps
1. Commit everything. `factory.mjs status` clean.
2. Final QA: agent `qa` with releaseId and the current sourceHash (`factory.mjs context <any task>` prints it).
3. `verify.mjs release <id>` (gate 6). FAIL: fix through a task, never deploy.
4. `verify.mjs deploy <id>` (gate 7): deploy, healthcheck, smoke, rollback on failure.
   healthcheck must assert HTTPS and that the deployed revision equals `$DEPLOY_SHA`; smoke must cover critical flows and fail on console/runtime errors.
5. After deploy run agent `qa` against the live URL for screenshots.
6. Commit evidence and docs/RELEASE_REPORT.md. Deliver: URL, repo, version and SHA, features, test and QA results, screenshots, status, architecture link, limitations, open non-blocking defects, local run instructions.

**Failure:** FAILED or ROLLED_BACK is never reported as success. No rollback available: say so immediately.
**Never:** create unapproved paid resources, change billing, delete environments, run destructive migrations.
**Done when:** deploy evidence status DEPLOYED and report delivered.
