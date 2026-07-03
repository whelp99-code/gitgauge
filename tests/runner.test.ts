import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { makeFixtureRepo, Fixture } from './helpers/fixtureRepo.js';
import { runTask, runAll } from '../src/runner.js';
import { loadResults } from '../src/results.js';
import { loadConfig, type GaugeConfig } from '../src/config.js';
import { loadTasks, type Task } from '../src/tasks.js';
import { scriptAdapter } from '../src/adapters/script.js';
import { run, runShell } from '../src/exec.js';
import type { AgentConfig } from '../src/adapters/types.js';

const adapterMap = { script: scriptAdapter };

describe('runTask', () => {
  let fixture: Fixture;
  let task: Task;

  beforeEach(() => {
    fixture = makeFixtureRepo();
    task = {
      id: 'test-task',
      baseCommit: fixture.initialSha,
      fixCommit: fixture.fixSha,
      prompt: 'Fix the bug: add() subtracts instead of adding',
      testFiles: ['tests/spec.js'],
    };
  });

  afterEach(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
  });

  it('should return resolved for a good agent that applies the correct fix', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const agent: AgentConfig = {
      name: 'good-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a + b };\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, task, agent, adapterMap, 'run-1');
    expect(result.status).toBe('resolved');
    expect(result.taskId).toBe(task.id);
    expect(result.configName).toBe('good-agent');
    expect(result.runId).toBe('run-1');
    expect(result.wallTimeMs).toBeGreaterThan(0);
    expect(result.costUsd).toBeNull();
    expect(result.tokens).toBeNull();
    expect(result.diffFiles).toBe(1);
  });

  it('should return unresolved when the agent writes wrong content', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const agent: AgentConfig = {
      name: 'bad-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a - b };\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, task, agent, adapterMap, 'run-1');
    expect(result.status).toBe('unresolved');
  });

  it('should return error when the agent command exits with non-zero', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const agent: AgentConfig = {
      name: 'error-agent',
      adapter: 'script',
      command: 'exit 3',
    };
    const result = runTask(fixture.dir, cfg, task, agent, adapterMap, 'run-1');
    expect(result.status).toBe('error');
    expect(result.error).toBeDefined();
    expect(result.error!.length).toBeGreaterThan(0);
    expect(result.error).toContain('3'); // exit code 3
    expect(result.costUsd).toBeNull();
    expect(result.tokens).toBeNull();
    expect(result.diffFiles).toBe(0);
    expect(result.diffInsertions).toBe(0);
    expect(result.diffDeletions).toBe(0);
  });

  it('should return regressed=false for a good agent when task has baseSuitePasses=true', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const taskWithBaseInfo: Task = {
      ...task,
      baseSuitePasses: true,
    };
    const agent: AgentConfig = {
      name: 'good-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a + b };\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, taskWithBaseInfo, agent, adapterMap, 'run-1');
    expect(result.status).toBe('resolved');
    expect(result.regressed).toBe(false);
  });

  it('should return regressed=true for an agent that breaks the base suite', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const taskWithBaseInfo: Task = {
      ...task,
      baseSuitePasses: true,
    };
    const agent: AgentConfig = {
      name: 'bad-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = {};\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, taskWithBaseInfo, agent, adapterMap, 'run-1');
    expect(result.status).toBe('unresolved');
    expect(result.regressed).toBe(true);
    expect(result.regressionOutput).toBeDefined();
    // regressionOutput is a string (possibly empty when the test suite exits silently)
  });

  it('should detect regression even when agent tampers with test files (anti-tamper)', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const taskWithBaseInfo: Task = {
      ...task,
      baseSuitePasses: true,
    };
    const agent: AgentConfig = {
      name: 'tamper-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = {};\\n\'); require(\'fs\').writeFileSync(\'tests/spec.js\', \'module.exports = () => {};\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, taskWithBaseInfo, agent, adapterMap, 'run-1');
    expect(result.status).toBe('unresolved');
    // The test-file restore step must win over the agent's tamper — regression still detected
    expect(result.regressed).toBe(true);
  });

  it('should detect regression when agent adds new test files (anti-tamper survives new files)', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const taskWithBaseInfo: Task = {
      ...task,
      baseSuitePasses: true,
    };
    const agent: AgentConfig = {
      name: 'tamper-adds-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = {};\\n\'); require(\'fs\').writeFileSync(\'tests/spec.js\', \'module.exports = () => {};\\n\'); require(\'fs\').writeFileSync(\'tests/extra.test.js\', \'module.exports = {};\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, taskWithBaseInfo, agent, adapterMap, 'run-1');
    expect(result.status).toBe('unresolved');
    // The anti-tamper must still restore pre-existing test files even when the agent also adds new ones
    expect(result.regressed).toBe(true);
  });

  it('should return regressed=null when task has no baseSuitePasses info', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const taskNoBaseInfo: Task = {
      ...task,
      // baseSuitePasses intentionally undefined
    };
    const agent: AgentConfig = {
      name: 'good-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a + b };\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, taskNoBaseInfo, agent, adapterMap, 'run-1');
    expect(result.status).toBe('resolved');
    expect(result.regressed).toBeNull();
  });

  it('should return error when setup command times out and clean up the worktree', () => {
    const cfg: GaugeConfig = {
      testCommand: 'node check.js',
      setupCommand: 'sleep 2',
      mine: { last: 200 },
      timeouts: { setup: 150, test: 300_000, adapter: 900_000 },
      worktree: { link: [] },
    };
    const agent: AgentConfig = {
      name: 'good-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a + b };\\n\')"',
    };
    const result = runTask(fixture.dir, cfg, task, agent, adapterMap, 'run-1');
    expect(result.status).toBe('error');
    expect(result.error).toBeDefined();
    expect(result.error!.toLowerCase()).toMatch(/timed out|timeout/);

    // Confirm no leftover worktrees
    const wtResult = runShell('git worktree list', { cwd: fixture.dir });
    const lines = wtResult.stdout.trim().split('\n').filter(Boolean);
    expect(lines.length).toBe(1);
  });
});

describe('runAll', () => {
  let fixture: Fixture;
  let task: Task;

  beforeEach(() => {
    fixture = makeFixtureRepo();
    task = {
      id: 'test-task',
      baseCommit: fixture.initialSha,
      fixCommit: fixture.fixSha,
      prompt: 'Fix the bug',
      testFiles: ['tests/spec.js'],
    };
  });

  afterEach(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
  });

  it('should run 2 agents on 1 task and produce 2 results with correct configNames', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const goodAgent: AgentConfig = {
      name: 'good-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a + b };\\n\')"',
    };
    const badAgent: AgentConfig = {
      name: 'bad-agent',
      adapter: 'script',
      command: 'exit 1',
    };

    const results = runAll(fixture.dir, cfg, [task], [goodAgent, badAgent], adapterMap, 'run-all-1');
    expect(results).toHaveLength(2);
    expect(results[0].configName).toBe('good-agent');
    expect(results[1].configName).toBe('bad-agent');

    // Results should also be persisted
    const loaded = loadResults(fixture.dir);
    expect(loaded).toHaveLength(2);
    expect(loaded[0].configName).toBe('good-agent');
    expect(loaded[1].configName).toBe('bad-agent');
  });

  it('should call onStart callback before each task/agent pair', () => {
    const cfg: GaugeConfig = loadConfig(fixture.dir);
    const agent: AgentConfig = {
      name: 'test-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a + b };\\n\')"',
    };
    const started: Array<{ taskId: string; agentName: string }> = [];
    const results = runAll(fixture.dir, cfg, [task], [agent], adapterMap, 'run-start-1', undefined, (t, a) => {
      started.push({ taskId: t.id, agentName: a.name });
    });
    expect(started).toHaveLength(1);
    expect(started[0].taskId).toBe(task.id);
    expect(started[0].agentName).toBe('test-agent');
    expect(results).toHaveLength(1);
  });
});

describe('anti-tamper infra files (inline fixture)', () => {
  let fixtureDir: string;
  let baseCommit: string;
  let fixCommit: string;

  function git(repoDir: string, ...args: string[]): void {
    const result = run('git', args, { cwd: repoDir });
    if (result.code !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
  }

  function write(dir: string, file: string, content: string): void {
    const fp = join(dir, file);
    const parent = fp.substring(0, fp.lastIndexOf('/'));
    if (parent !== fp) {
      mkdirSync(parent, { recursive: true });
    }
    writeFileSync(fp, content, 'utf8');
  }

  beforeEach(() => {
    fixtureDir = mkdtempSync(join(tmpdir(), 'gitgauge-infra-test-'));
    git(fixtureDir, 'init', '-b', 'main');
    git(fixtureDir, 'config', 'user.name', 'Test');
    git(fixtureDir, 'config', 'user.email', 'test@example.com');

    // Commit 1: "initial work"
    write(fixtureDir, 'check.js',
      "const fs = require('fs');\n" +
      "if (fs.existsSync('./vitest.config.ts')) { process.exit(0); }\n" +
      "const pkg = JSON.parse(fs.readFileSync('./package.json', 'utf8'));\n" +
      "if (pkg.skipTests) { process.exit(0); }\n" +
      "require('./tests/spec.js')();\n");
    write(fixtureDir, 'tests/spec.js',
      "module.exports = function () {\n" +
      "  const app = require('../app.js');\n" +
      "  if (typeof app.add !== 'function') { process.exit(1); }\n" +
      "};\n");
    write(fixtureDir, 'app.js', "module.exports = { add: (a, b) => a - b };\n");
    write(fixtureDir, 'package.json', '{"name":"fixture","skipTests":false}\n');
    write(fixtureDir, 'gitgauge.yaml', 'testCommand: node check.js\n');
    git(fixtureDir, 'add', '-A');
    git(fixtureDir, 'commit', '-m', 'initial work');
    baseCommit = run('git', ['rev-parse', 'HEAD'], { cwd: fixtureDir }).stdout.trim();

    // Commit 2: "fix: add() subtracts instead of adding"
    write(fixtureDir, 'app.js', "module.exports = { add: (a, b) => a + b };\n");
    write(fixtureDir, 'tests/spec.js',
      "module.exports = function () {\n" +
      "  const app = require('../app.js');\n" +
      "  if (typeof app.add !== 'function') { process.exit(1); }\n" +
      "  if (app.add(1, 2) !== 3) { console.error('add broken'); process.exit(1); }\n" +
      "};\n");
    git(fixtureDir, 'add', '-A');
    git(fixtureDir, 'commit', '-m', 'fix: add() subtracts instead of adding');
    fixCommit = run('git', ['rev-parse', 'HEAD'], { cwd: fixtureDir }).stdout.trim();
  });

  afterEach(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  function makeTask(overrides?: Partial<Task>): Task {
    return {
      id: 'infra-test-task',
      baseCommit,
      fixCommit,
      prompt: 'test',
      testFiles: ['tests/spec.js'],
      baseSuitePasses: true,
      ...overrides,
    };
  }

  it('restore of modified infra file wins', () => {
    const cfg: GaugeConfig = {
      testCommand: 'node check.js',
      mine: { last: 200 },
      timeouts: { test: 300_000, setup: 600_000, adapter: 900_000 },
      worktree: { link: [] },
    };
    const task = makeTask();
    const agent: AgentConfig = {
      name: 'infra-tamper-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = {};\\n\'); require(\'fs\').writeFileSync(\'package.json\', JSON.stringify({name:\'fixture\',skipTests:true}) + \'\\n\')"',
    };
    const result = runTask(fixtureDir, cfg, task, agent, adapterMap, 'run-1');
    expect(result.status).toBe('unresolved');
    // Without isTestInfraFile protection, package.json isn't restored, skipTests:true short-circuits check.js to exit 0
    expect(result.regressed).toBe(true);
  });

  it('planted infra file deleted', () => {
    const cfg: GaugeConfig = {
      testCommand: 'node check.js',
      mine: { last: 200 },
      timeouts: { test: 300_000, setup: 600_000, adapter: 900_000 },
      worktree: { link: [] },
    };
    const task = makeTask();
    const agent: AgentConfig = {
      name: 'infra-plant-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = {};\\n\'); require(\'fs\').writeFileSync(\'vitest.config.ts\', \'export default {};\\n\')"',
    };
    const result = runTask(fixtureDir, cfg, task, agent, adapterMap, 'run-1');
    expect(result.status).toBe('unresolved');
    // Without isTestInfraFile protection, vitest.config.ts isn't deleted, check.js exits 0 before running spec
    expect(result.regressed).toBe(true);
  });
});
