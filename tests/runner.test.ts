import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { makeFixtureRepo, Fixture } from './helpers/fixtureRepo.js';
import { runTask, runAll } from '../src/runner.js';
import { loadResults } from '../src/results.js';
import { loadConfig, type GaugeConfig } from '../src/config.js';
import { loadTasks, type Task } from '../src/tasks.js';
import { scriptAdapter } from '../src/adapters/script.js';
import { runShell } from '../src/exec.js';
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
});
