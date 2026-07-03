import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { makeFixtureRepo, Fixture } from './helpers/fixtureRepo.js';
import { initCommand } from '../src/commands/init.js';
import { mineCommand } from '../src/commands/mine.js';
import { runCommand } from '../src/commands/run.js';
import { reportCommand } from '../src/commands/report.js';
import { loadTasks } from '../src/tasks.js';
import { loadResults, appendResult } from '../src/results.js';

describe('initCommand', () => {
  let repoDir: string;

  beforeEach(() => {
    repoDir = mkdtempSync(join(tmpdir(), 'gitgauge-cmd-init-'));
  });

  afterEach(() => {
    rmSync(repoDir, { recursive: true, force: true });
  });

  it('should create gitgauge.yaml and .gitgauge/.gitignore', () => {
    const paths = initCommand(repoDir);
    expect(paths).toHaveLength(2);

    const yamlPath = join(repoDir, 'gitgauge.yaml');
    const gitignorePath = join(repoDir, '.gitgauge', '.gitignore');

    expect(existsSync(yamlPath)).toBe(true);
    expect(existsSync(gitignorePath)).toBe(true);
    expect(readFileSync(gitignorePath, 'utf8')).toBe('*\n');
  });

  it('should be idempotent — not overwrite existing gitgauge.yaml', () => {
    const yamlPath = join(repoDir, 'gitgauge.yaml');
    const customContent = 'testCommand: "echo custom"\n';
    writeFileSync(yamlPath, customContent, 'utf8');

    const paths = initCommand(repoDir);
    const content = readFileSync(yamlPath, 'utf8');
    expect(content).toBe(customContent);
    expect(paths).toEqual([join(repoDir, '.gitgauge', '.gitignore')]);
  });

  it('should return no paths on second call', () => {
    const first = initCommand(repoDir);
    expect(first).toHaveLength(2);
    const second = initCommand(repoDir);
    expect(second).toEqual([]);
  });
});

describe('mineCommand', () => {
  let fixture: Fixture;

  beforeEach(() => {
    fixture = makeFixtureRepo();
  });

  afterEach(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
  });

  it('should find and verify exactly 1 candidate from the fixture repo', () => {
    const logs: string[] = [];
    const result = mineCommand(fixture.dir, {}, (s) => logs.push(s));
    expect(result.candidates).toBe(1);
    expect(result.verified).toBe(1);

    const tasks = loadTasks(fixture.dir);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].fixCommit).toBe(fixture.fixSha);

    expect(logs.some((l) => l.includes('Verifying'))).toBe(true);
  });

  it('should report promptQuality and counts for the mined task', () => {
    const result = mineCommand(fixture.dir, {}, () => {});
    expect(result.candidates).toBe(1);
    expect(result.verified).toBe(1);
    expect(result.rich).toBe(0);
    expect(result.titleOnly).toBe(1);

    const tasks = loadTasks(fixture.dir);
    expect(tasks[0].promptQuality).toBe('title-only');
  });

  it('should skip title-only tasks when requireBody is true', () => {
    const logs: string[] = [];
    const result = mineCommand(fixture.dir, { requireBody: true }, (s) => logs.push(s));
    expect(result.candidates).toBe(1);
    expect(result.verified).toBe(0);
    expect(result.rich).toBe(0);
    expect(result.titleOnly).toBe(0);

    const tasks = loadTasks(fixture.dir);
    expect(tasks).toHaveLength(0);

    const skipLogs = logs.filter((l) => l.includes('Skipped (title-only)'));
    expect(skipLogs.length).toBeGreaterThanOrEqual(1);
  });
});

describe('runCommand and reportCommand', () => {
  let fixture: Fixture;
  let agentConfigDir: string;
  let agentConfigPath: string;

  beforeEach(() => {
    fixture = makeFixtureRepo();
    agentConfigDir = mkdtempSync(join(tmpdir(), 'gitgauge-agent-cfg-'));
    agentConfigPath = join(agentConfigDir, 'good-agent.yaml');
    // Use quoted YAML for the command value to avoid YAML interpreting { } as flow mappings
    const yamlContent = `name: test-agent
adapter: script
command: "node -e \\"require('fs').writeFileSync('app.js','module.exports = { add: (a,b)=>a+b };')\\""\n`;
    writeFileSync(agentConfigPath, yamlContent, 'utf8');
  });

  afterEach(() => {
    rmSync(fixture.dir, { recursive: true, force: true });
    rmSync(agentConfigDir, { recursive: true, force: true });
  });

  it('should run a task and produce resolved result', () => {
    // First mine tasks
    mineCommand(fixture.dir, {}, () => {});

    // Then run
    const logs: string[] = [];
    const results = runCommand(fixture.dir, { configs: [agentConfigPath] }, (s) => logs.push(s));
    expect(results).toHaveLength(1);
    expect(results[0].configName).toBe('test-agent');
    expect(results[0].status).toBe('resolved');

    // Results persisted
    const loaded = loadResults(fixture.dir);
    expect(loaded).toHaveLength(1);

    expect(logs.some((l) => l.includes('Running'))).toBe(true);
  });

  it('should reportCommand return table containing config name', () => {
    mineCommand(fixture.dir, {}, () => {});
    runCommand(fixture.dir, { configs: [agentConfigPath] }, () => {});

    const table = reportCommand(fixture.dir, {});
    expect(table).toContain('test-agent');
    expect(table).toContain('RESOLVED');
  });

  it('should filter latest run by default and show all runs with --all', () => {
    mineCommand(fixture.dir, {}, () => {});

    // First run
    runCommand(fixture.dir, { configs: [agentConfigPath] }, () => {});

    // Add a fabricated earlier run with a different configName
    appendResult(fixture.dir, {
      runId: 'earlier-run',
      taskId: 'old-task',
      configName: 'old-agent',
      status: 'resolved',
      wallTimeMs: 100,
      costUsd: null,
      tokens: null,
      diffFiles: 0,
      diffInsertions: 0,
      diffDeletions: 0,
      regressed: null,
    });

    // Second run (real)
    runCommand(fixture.dir, { configs: [agentConfigPath] }, () => {});

    // Default (latest run only) should not include 'old-agent'
    const defaultReport = reportCommand(fixture.dir, {});
    expect(defaultReport).not.toContain('old-agent');
    expect(defaultReport).toContain('test-agent');

    // With --all, should include 'old-agent'
    const allReport = reportCommand(fixture.dir, { all: true });
    expect(allReport).toContain('old-agent');
    expect(allReport).toContain('test-agent');
  });
});
