# agentgauge MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CLI that mines fail-to-pass eval tasks from a repo's git history and compares agent configurations (resolve rate, cost, wall time) on them.

**Architecture:** Pure-logic modules (heuristics, report) + thin subprocess wrappers (git, exec) + an Adapter interface so the whole pipeline is testable with a fake `script` agent. No Docker in MVP; isolation via throwaway git worktrees.

**Tech Stack:** Node 20+, TypeScript (ESM, strict), commander, yaml, zod. Tests: vitest with programmatically-built fixture git repos in tmpdir.

## Global Constraints

- Node >= 20, `"type": "module"`, TS `strict: true`, module `NodeNext`
- Runtime deps only: `commander`, `yaml`, `zod`
- No network and no real `claude` invocation in any test
- All state under target repo's `.agentgauge/` (tasks/, results.jsonl, logs/) — gitignored via `.agentgauge/.gitignore` containing `*`
- Default timeouts: test command 300_000ms, adapter 900_000ms
- Working name `agentgauge`; bin `agentgauge`

---

### Task 1: Scaffold

**Files:** Create `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `src/version.ts`, `tests/smoke.test.ts`

package.json: name agentgauge 0.0.1, bin `./dist/cli.js`, scripts `test: vitest run`, `typecheck: tsc --noEmit`, `build: tsc -p tsconfig.build.json`. Deps commander/yaml/zod; dev typescript/vitest/tsx/@types/node.
tsconfig: NodeNext/ES2022/strict, includes src+tests. tsconfig.build.json: extends, rootDir src, outDir dist, include src only.
.gitignore: node_modules, dist, .agentgauge.

- [ ] Smoke test `tests/smoke.test.ts` asserts `VERSION === '0.0.1'` from `src/version.ts` → fail → implement → pass
- [ ] `npm install`, `npm test`, `npm run typecheck` green → commit "chore: scaffold agentgauge"

### Task 2: exec — subprocess wrapper

**Files:** Create `src/exec.ts`, `tests/exec.test.ts`

**Produces:**
```ts
export interface ExecResult { code: number; stdout: string; stderr: string; timedOut: boolean }
export function run(cmd: string, args: string[], opts: { cwd: string; timeoutMs?: number; env?: NodeJS.ProcessEnv }): ExecResult
export function runShell(command: string, opts: { cwd: string; timeoutMs?: number; env?: NodeJS.ProcessEnv }): ExecResult // via ['sh','-c',command]
```
Impl: `child_process.spawnSync`, `encoding:'utf8'`, timeout → `timedOut: true, code: -1` (spawnSync error ETIMEDOUT). Never throws on non-zero exit.

- [ ] Tests: echo stdout captured; `sh -c 'exit 3'` → code 3; `sleep 5` with 200ms timeout → timedOut; env var passthrough
- [ ] fail → implement → pass → commit "feat: exec wrapper"

### Task 3: config — agentgauge.yaml

**Files:** Create `src/config.ts`, `tests/config.test.ts`

**Produces:**
```ts
export const ConfigSchema: z.ZodType // { testCommand: string(min 1); setupCommand?: string; mine?: { last: number = 200 } }
export interface GaugeConfig { testCommand: string; setupCommand?: string; mine: { last: number } }
export function loadConfig(repoDir: string): GaugeConfig // reads <repoDir>/agentgauge.yaml, throws readable error if missing/invalid
export function defaultConfigYaml(): string // commented template
```

- [ ] Tests: valid yaml loads; defaults applied (mine.last=200); missing file → error containing 'agentgauge.yaml'; missing testCommand → zod error
- [ ] fail → implement → pass → commit "feat: config loading"

### Task 4: git helpers + fixture repo

**Files:** Create `src/git.ts`, `tests/helpers/fixtureRepo.ts`, `tests/git.test.ts`

**Produces (`src/git.ts`):**
```ts
export interface CommitInfo { sha: string; subject: string; body: string }
export function listCommits(repoDir: string, last: number): CommitInfo[] // git log -n --format=%H%x1f%s%x1f%b%x1e, newest first
export function changedFiles(repoDir: string, sha: string): string[]    // diff-tree --no-commit-id --name-only -r
export function showFileAt(repoDir: string, sha: string, file: string): string | null // git show sha:file; null on missing
export function parentSha(repoDir: string, sha: string): string | null  // rev-parse sha^, null for root
export function addWorktree(repoDir: string, sha: string): string       // mkdtemp + git worktree add --detach <dir> <sha>
export function removeWorktree(repoDir: string, dir: string): void      // worktree remove --force + rm -rf fallback
export function diffStat(worktreeDir: string): { files: number; insertions: number; deletions: number } // git add -A -N first, then diff --shortstat HEAD
```

**Produces (`tests/helpers/fixtureRepo.ts`):**
```ts
export interface Fixture { dir: string; initialSha: string; fixSha: string; docsSha: string }
export function makeFixtureRepo(): Fixture
```
History (each commit via git add -A/commit, `git config` user set, `git init -b main`):
1. "initial work" — `check.js`: `require('./tests/spec.js')();` / `tests/spec.js`: exports fn asserting `typeof app.add === 'function'` else exit 1 / `app.js`: `module.exports = { add: (a, b) => a - b };` (bug) / `agentgauge.yaml`: `testCommand: node check.js`
2. "fix: add() subtracts instead of adding" — `app.js` → `a + b`; `tests/spec.js` → adds `if (app.add(1, 2) !== 3) { console.error('add broken'); process.exit(1); }`
3. "docs: update readme" — `README.md`

- [ ] Tests: listCommits order+subjects; changedFiles(fixSha) = app.js + tests/spec.js; showFileAt both commits differ, missing → null; parentSha(initial)=null; worktree add/remove roundtrip (file exists at right version); diffStat counts an edit + an untracked new file
- [ ] fail → implement → pass → commit "feat: git helpers and fixture repo"

### Task 5: mining heuristics (pure)

**Files:** Create `src/mine/heuristics.ts`, `tests/heuristics.test.ts`

**Produces:**
```ts
export function isTestFile(file: string): boolean
// segments test|tests|specs|__tests__ ; basename \.(test|spec)\.[cm]?[jt]sx?$ ; ^test_.*\.py$ ; _test\.py$
export interface Candidate { sha: string; subject: string; body: string; testFiles: string[]; sourceFiles: string[] }
export function classifyCommit(c: CommitInfo, files: string[]): Candidate | null
// bugfix regex /\b(fix(es|ed)?|bug|error|crash|defect|regression)\b/i or /수정|오류|버그/ on subject+body
// needs ≥1 testFile and ≥1 sourceFile (non-test, not *.md); else null
```

- [ ] Table-driven tests: isTestFile positives/negatives (incl. `tests/spec.js`, `src/foo.test.ts`, `test_x.py`, `attest.js` negative); classifyCommit: fix commit → Candidate with correct split; docs commit → null; fix msg but no test change → null
- [ ] fail → implement → pass → commit "feat: mining heuristics"

### Task 6: task store

**Files:** Create `src/tasks.ts`, `tests/tasks.test.ts`

**Produces:**
```ts
export interface Task { id: string; baseCommit: string; fixCommit: string; prompt: string; testFiles: string[] }
export function makeTaskId(sha: string, subject: string): string // sha7 + '-' + kebab slug ≤30
export function saveTask(repoDir: string, t: Task): string  // .agentgauge/tasks/<id>.yaml, mkdir -p
export function loadTasks(repoDir: string): Task[]          // sorted by id; [] if dir missing
```

- [ ] Tests: save→load roundtrip; slug strips non-alnum; empty dir → []
- [ ] fail → implement → pass → commit "feat: task store"

### Task 7: overlay + verify

**Files:** Create `src/overlay.ts`, `src/mine/verify.ts`, `tests/verify.test.ts`

**Produces:**
```ts
// overlay.ts
export function overlayFilesFromCommit(repoDir: string, worktreeDir: string, sha: string, files: string[]): void
// showFileAt each; write (mkdir -p) or delete when null

// mine/verify.ts
export interface VerifyResult { ok: boolean; reason?: string }
export function verifyCandidate(repoDir: string, cfg: GaugeConfig, cand: Candidate): VerifyResult
```
verify logic: parent null → reject 'root commit'. Worktree@fix: setupCommand?, testCommand must pass else 'tests fail at fix commit'. Worktree@parent: setupCommand?, overlay cand.testFiles from fix sha, testCommand must FAIL else 'tests already pass at base'. Worktrees removed in finally.

- [ ] Tests (fixture from Task 4): fix candidate → ok; synthetic candidate where tests pass at base (testFiles=[]→ overlay nothing… instead craft candidate with docsSha? Use candidate {sha: fixSha, testFiles: []} → base run passes → reject); root commit reject
- [ ] fail → implement → pass → commit "feat: fail-to-pass verification"

### Task 8: adapters

**Files:** Create `src/adapters/types.ts`, `src/adapters/script.ts`, `src/adapters/claudeCode.ts`, `tests/adapters.test.ts`

**Produces:**
```ts
// types.ts
export interface AgentConfig { name: string; adapter: 'claude-code' | 'script'; model?: string; args?: string[]; command?: string }
export function loadAgentConfig(file: string): AgentConfig // YAML + zod; script requires command
export interface AdapterOutcome { costUsd: number | null; tokens: number | null }
export interface AdapterInput { worktreeDir: string; prompt: string; config: AgentConfig; timeoutMs: number }
export interface Adapter { run(input: AdapterInput): AdapterOutcome } // throws AdapterError on failure
export class AdapterError extends Error {}

// script.ts — runShell(config.command, cwd worktree, env AGENTGAUGE_PROMPT=prompt); non-zero/timeout → AdapterError; outcome nulls
export const scriptAdapter: Adapter

// claudeCode.ts
export function buildClaudeArgs(config: AgentConfig, prompt: string): string[]
// ['-p', prompt, '--output-format','json','--permission-mode','acceptEdits'] + model? ['--model', m] + (config.args ?? [])
export function parseClaudeJson(stdout: string): AdapterOutcome
// JSON.parse → total_cost_usd ?? null ; usage.input_tokens+output_tokens ?? null ; malformed → both null
export const claudeCodeAdapter: Adapter // run('claude', args, cwd worktree); non-zero → AdapterError
export const adapters: Record<string, Adapter> // {'claude-code': claudeCodeAdapter, script: scriptAdapter}
```

- [ ] Tests: loadAgentConfig valid/invalid; scriptAdapter writes file in cwd (command `node -e "..."`), env prompt visible, exit 2 → AdapterError; buildClaudeArgs exact argv w/ and w/o model+args; parseClaudeJson happy/missing-usage/garbage
- [ ] fail → implement → pass → commit "feat: agent adapters"

### Task 9: score + results

**Files:** Create `src/score.ts`, `src/results.ts`, `tests/score.test.ts`, `tests/results.test.ts`

**Produces:**
```ts
// score.ts
export interface Score { resolved: boolean; exitCode: number; diff: { files: number; insertions: number; deletions: number } }
export function scoreWorktree(repoDir: string, worktreeDir: string, cfg: GaugeConfig, task: Task): Score
// order: diffStat FIRST (agent-only diff) → overlay task.testFiles from fixCommit → runShell(testCommand) → resolved = code===0

// results.ts
export interface RunResult { runId: string; taskId: string; configName: string; status: 'resolved'|'unresolved'|'error'; wallTimeMs: number; costUsd: number|null; tokens: number|null; diffFiles: number; diffInsertions: number; diffDeletions: number; error?: string }
export function appendResult(repoDir: string, r: RunResult): void // .agentgauge/results.jsonl, mkdir -p
export function loadResults(repoDir: string): RunResult[] // [] if missing
```

- [ ] score tests (fixture): worktree@base + manual good fix → resolved true, diff files===1; no fix → resolved false; diff captured pre-overlay
- [ ] results tests: append 2, load 2, roundtrip fields; missing file → []
- [ ] fail → implement → pass → commit "feat: scoring and results store"

### Task 10: runner

**Files:** Create `src/runner.ts`, `tests/runner.test.ts`

**Consumes:** git.addWorktree/removeWorktree, adapters, scoreWorktree, RunResult.

**Produces:**
```ts
export function runTask(repoDir: string, cfg: GaugeConfig, task: Task, agent: AgentConfig, adapterMap: Record<string, Adapter>, runId: string): RunResult
export function runAll(repoDir: string, cfg: GaugeConfig, tasks: Task[], agents: AgentConfig[], adapterMap: Record<string, Adapter>, runId: string, onResult?: (r: RunResult) => void): RunResult[]
```
runTask: worktree@base → setup (fail → status error) → time adapter.run (AdapterError → status error) → scoreWorktree → result; finally removeWorktree. runAll: nested loop agents×tasks, appendResult + onResult per item.

- [ ] Tests (fixture + script adapter): good-agent config → resolved; bad-agent (wrong content) → unresolved; `exit 3` agent → error with message; results.jsonl has rows for 2 configs × 1 task
- [ ] fail → implement → pass → commit "feat: runner"

### Task 11: report (pure)

**Files:** Create `src/report.ts`, `tests/report.test.ts`

**Produces:**
```ts
export interface SummaryRow { config: string; total: number; resolved: number; errors: number; avgCostUsd: number | null; avgWallTimeMs: number; avgDiffLines: number }
export function summarize(results: RunResult[]): SummaryRow[] // group by configName, insertion order
export function renderTable(rows: SummaryRow[]): string // fixed-width columns: CONFIG RESOLVED ERRORS AVG COST AVG TIME AVG DIFF; resolved as 'x/y'; cost '$0.42' or '-'
```

- [ ] Tests: two configs aggregated correctly (null costs → '-', mixed nulls averaged over non-null); renderTable snapshot-ish string contains aligned headers+rows
- [ ] fail → implement → pass → commit "feat: report"

### Task 12: commands + CLI wiring

**Files:** Create `src/commands/init.ts`, `src/commands/mine.ts`, `src/commands/run.ts`, `src/commands/report.ts`, `src/cli.ts`, `tests/commands.test.ts`

**Produces:**
```ts
export function initCommand(repoDir: string): string[] // writes agentgauge.yaml (if absent) + .agentgauge/.gitignore('*'); returns created paths
export function mineCommand(repoDir: string, opts: { last?: number }, log: (s: string) => void): { candidates: number; verified: number }
export function runCommand(repoDir: string, opts: { configs: string[]; task?: string }, log: (s: string) => void): RunResult[]
export function reportCommand(repoDir: string, opts: { all?: boolean }): string // default: latest runId only
```
cli.ts: commander program `agentgauge` with init / mine `--last <n>` / run `-c <file...>` `--task <id>` / report `--all`; handlers call command fns with `process.cwd()`, print, exit 1 on throw. No logic in cli.ts.

- [ ] Tests (fixture): initCommand creates files, idempotent; mineCommand on fixture → 1 verified task saved; runCommand with script agent config yaml → results written; reportCommand returns table containing config name; --all vs latest-run filtering
- [ ] fail → implement → pass → commit "feat: CLI commands"
- [ ] Final: `npm test` + `npm run typecheck` all green → commit any strays → done

## Self-Review Notes

- Spec coverage: init/mine/run/report all mapped (Tasks 3–12); logs dir deferred-noted in spec is satisfied by results.jsonl + captured outputs in RunResult.error (MVP cut: per-run log files dropped — spec's "logs/" line relaxed, recorded here).
- Type consistency: Task/RunResult/AgentConfig signatures repeated verbatim in consuming tasks.
- No TBDs; fixture history fully specified in Task 4.
