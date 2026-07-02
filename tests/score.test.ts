import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { rmSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import { makeFixtureRepo, Fixture } from './helpers/fixtureRepo.js';
import { addWorktree, removeWorktree } from '../src/git.js';
import { scoreWorktree } from '../src/score.js';
import type { GaugeConfig } from '../src/config.js';
import type { Task } from '../src/tasks.js';

let fixture: Fixture;
const cfg: GaugeConfig = { testCommand: 'node check.js', mine: { last: 200 }, timeouts: { test: 300_000, setup: 600_000, adapter: 900_000 }, worktree: { link: [] } };

beforeAll(() => {
  fixture = makeFixtureRepo();
});

afterAll(() => {
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe('scoreWorktree', () => {
  it('should return resolved=true and diff.files===1 when agent applies correct fix', () => {
    const worktreeDir = addWorktree(fixture.dir, fixture.initialSha);
    try {
      // Manually apply the correct fix (what an agent would produce)
      writeFileSync(join(worktreeDir, 'app.js'), 'module.exports = { add: (a, b) => a + b };\n', 'utf8');

      const task: Task = {
        id: 'test-task',
        baseCommit: fixture.initialSha,
        fixCommit: fixture.fixSha,
        prompt: 'Fix the bug',
        testFiles: ['tests/spec.js'],
      };

      const result = scoreWorktree(fixture.dir, worktreeDir, cfg, task);
      expect(result.resolved).toBe(true);
      expect(result.exitCode).toBe(0);
      // diffStat captures the agent's edit to app.js only (1 file), NOT the overlaid test files
      expect(result.diff.files).toBe(1);
      expect(result.diff.insertions).toBeGreaterThan(0);
    } finally {
      removeWorktree(fixture.dir, worktreeDir);
    }
  });

  it('should return resolved=false when no fix is applied', () => {
    const worktreeDir = addWorktree(fixture.dir, fixture.initialSha);
    try {
      // No fix applied — buggy app.js remains
      const task: Task = {
        id: 'test-task-2',
        baseCommit: fixture.initialSha,
        fixCommit: fixture.fixSha,
        prompt: 'Fix the bug',
        testFiles: ['tests/spec.js'],
      };

      const result = scoreWorktree(fixture.dir, worktreeDir, cfg, task);
      expect(result.resolved).toBe(false);
      expect(result.exitCode).not.toBe(0);
      // diffStat captures 0 changes since we didn't modify anything
      expect(result.diff.files).toBe(0);
    } finally {
      removeWorktree(fixture.dir, worktreeDir);
    }
  });

  it('should return resolved=false when test command times out', () => {
    const worktreeDir = addWorktree(fixture.dir, fixture.initialSha);
    const localCfg: GaugeConfig = {
      testCommand: 'sleep 2',
      mine: { last: 200 },
      timeouts: { test: 150, setup: 600_000, adapter: 900_000 },
      worktree: { link: [] },
    };
    try {
      const task: Task = {
        id: 'test-task-timeout',
        baseCommit: fixture.initialSha,
        fixCommit: fixture.fixSha,
        prompt: 'Fix the bug',
        testFiles: ['tests/spec.js'],
      };
      const result = scoreWorktree(fixture.dir, worktreeDir, localCfg, task);
      expect(result.resolved).toBe(false);
    } finally {
      removeWorktree(fixture.dir, worktreeDir);
    }
  });
});
