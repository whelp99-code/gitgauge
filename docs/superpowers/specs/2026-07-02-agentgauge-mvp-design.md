# agentgauge MVP Design

Date: 2026-07-02
Status: Draft (working name `agentgauge` — final name pending collision check; "AgentBench" is taken by THUDM). Update 2026-07-02: name finalized as `gitgauge` — `agentgauge` is squatted on npm.

## Problem

There is no way to measure whether a coding-agent configuration change (model choice,
CLAUDE.md edit, skill added/removed) actually improves agent performance **on your own
repository**. Public benchmarks (SWE-bench) run on famous OSS repos, require ~120GB-class
resources, and no longer support custom-repo task creation. Prompt-level eval tools
(Promptfoo, DeepEval) don't execute real patches against real test suites.

agentgauge is a CLI that mines evaluation tasks from a repo's own git history and runs
competing agent configurations against them, scoring resolve rate, regressions, cost,
and wall time.

## MVP Scope

In scope:
- Node/Python repositories with a user-provided test command (e.g. `npm test`, `pytest`)
- Task mining from git history: bugfix commits that also change test files, verified
  fail-to-pass before becoming a task
- Local execution using git worktrees (no Docker in MVP — isolation is a later phase)
- One real agent adapter: Claude Code headless (`claude -p --output-format json`),
  plus a `script` adapter (any executable) used for testing and custom agents
- Terminal table report comparing configurations
- Results stored as JSONL under `.agentgauge/`

Out of scope (deferred):
- Docker/container isolation and dependency reconstruction for old commits
- LLM-generated problem statements (MVP uses the commit message, title-stripped of
  obvious spoilers is NOT attempted — accepted MVP weakness, noted in report)
- Codex/other adapters, HTML report, CI mode, cost budgeting

## Pipeline

### 1. `agentgauge init`
Detects repo root, asks nothing in MVP: writes `agentgauge.yaml` template with
`testCommand`, `setupCommand` (optional), `taskDir` defaults. User edits it.

### 2. `agentgauge mine [--last N]`
- Walk last N commits (default 200) on current branch.
- Candidate heuristic: commit message matches bugfix pattern (fix/bug/error/crash/오류/
  수정 etc.) AND diff touches ≥1 test file AND ≥1 non-test source file.
- Verification per candidate (in a temp worktree):
  1. Checkout fix commit `C`, run `testCommand` → must pass.
  2. Checkout `C~1`, overlay ONLY the test files from `C`, run `testCommand` → must fail.
- Verified candidates become task YAML files in `.agentgauge/tasks/<id>.yaml`:
  `id`, `baseCommit` (C~1), `fixCommit` (C), `prompt` (commit message body),
  `testFiles` (paths overlaid for scoring).

### 3. `agentgauge run -c <config.yaml> [-c <config2.yaml> ...] [--task <id>]`
Config YAML: `name`, `adapter` (`claude-code` | `script`), adapter options
(model, extra CLI args, or script path).
Per (task × config):
1. Create temp worktree at `baseCommit`.
2. Run `setupCommand` if present.
3. Invoke adapter with the task prompt; adapter edits files in the worktree.
4. Score (below), append result to `.agentgauge/results.jsonl`, remove worktree.

### 4. Scoring
- Overlay task's `testFiles` from `fixCommit` onto the agent-modified worktree.
- Run `testCommand`: pass → `resolved`.
- Regression signal (MVP): if the agent's patch makes the suite fail in a way the
  baseline (unmodified `baseCommit` + overlaid tests) did not — MVP records only
  resolved/unresolved + raw exit codes; per-test regression diffing is deferred.
- Metrics: resolved (bool), wall time, diff stat (files/insertions/deletions),
  cost + tokens (parsed from Claude Code JSON output; null for script adapter).

### 5. `agentgauge report`
Reads `results.jsonl`, prints a config × metrics table: resolve rate, avg cost,
avg wall time, avg diff size. `--by-task` prints per-task matrix.

## Architecture

TypeScript / Node 20+, distributed via npm. Rationale: target users live in the
npm-based agent-CLI ecosystem (Claude Code, ccusage); vitest gives fast TDD.

Modules (each independently testable):
- `src/config.ts` — load/validate `agentgauge.yaml` (zod schema)
- `src/git.ts` — thin git helpers: log, changed files, worktree add/remove, show file at commit (child_process, no lib)
- `src/mine/heuristics.ts` — pure candidate classifier (commit msg + file lists in, boolean out)
- `src/mine/verify.ts` — fail-to-pass verification in worktrees
- `src/tasks.ts` — task model, YAML read/write to `.agentgauge/tasks/`
- `src/adapters/` — `types.ts` (Adapter interface), `claudeCode.ts`, `script.ts`
- `src/runner.ts` — orchestrates worktree → setup → adapter → score per (task × config)
- `src/score.ts` — overlay tests, run suite, collect metrics
- `src/report.ts` — pure formatting: results in, table string out
- `src/cli.ts` — commander wiring only, no logic

Interfaces: adapters receive `{worktreeDir, prompt, config}` and return
`{costUsd?, tokens?, raw?}`; everything else observes the worktree. This keeps the
runner agnostic and makes the whole pipeline testable with a fake script adapter.

## Error handling

- Mining: a candidate that errors during verification is skipped with a warning line
  (not fatal); `--verbose` shows why.
- Run: adapter non-zero exit or timeout (default 15 min) → result recorded as
  `error`, run continues with next (task × config).
- All subprocess output captured to `.agentgauge/logs/<runId>/`.

## Testing strategy (TDD)

- Pure modules (heuristics, config schema, report): direct unit tests.
- Git-dependent modules: fixture repos built programmatically in `os.tmpdir()` per
  test (helper `makeFixtureRepo()`); test command is `node check.js` — a script in
  the fixture whose pass/fail is controlled by file contents, so no real test
  framework needed inside fixtures.
- Runner/end-to-end: `script` adapter pointing at a fake agent script that applies a
  known-good or known-bad patch; asserts resolved/unresolved flow through to results
  and report.
- No network, no real Claude calls in tests. `claudeCode.ts` is tested at the
  "constructs the right argv / parses the JSON output" level with recorded samples.

## Risks accepted in MVP

1. No sandboxing: agent runs with user permissions in a local worktree.
2. Prompt spoilers: commit messages may reveal the fix; acceptable for
   config-vs-config comparison since all configs see the same prompt.
3. Old-commit environments may not build without Docker; mitigated by mining only
   recent history (default 200 commits) and the `setupCommand` hook.
