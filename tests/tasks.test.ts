import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { makeTaskId, saveTask, loadTasks } from '../src/tasks.js';
import type { Task } from '../src/tasks.js';

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'agentgauge-tasks-test-'));
}

describe('makeTaskId', () => {
  it('should produce a kebab-case slug from the subject, truncated to 30 chars', () => {
    const id = makeTaskId('a1b2c3d4e5f6', 'fix: add() subtracts instead of adding');
    // sha7: a1b2c3d, slug truncated to 30: "fix-add-subtracts-instead-of-a"
    expect(id).toBe('a1b2c3d-fix-add-subtracts-instead-of-a');
  });

  it('should truncate slug to at most 30 characters', () => {
    const longSubject = 'this is a very long subject with many many many many words in it';
    const id = makeTaskId('abcdef123456', longSubject);
    const slug = id.slice(8); // after 'abcdef1-'
    expect(slug.length).toBeLessThanOrEqual(30);
    expect(slug).not.toMatch(/^-/);
    expect(slug).not.toMatch(/-$/);
    expect(slug).not.toMatch(/--/);
  });

  it('should strip leading and trailing dashes from slug', () => {
    const id = makeTaskId('abc1234', '!fix!! something!!');
    expect(id).toBe('abc1234-fix-something');
  });
});

describe('saveTask / loadTasks', () => {
  it('should roundtrip a Task', () => {
    const repoDir = tmpDir();
    try {
      const task: Task = {
        id: 'abc1234-test-roundtrip',
        baseCommit: 'base-sha-123',
        fixCommit: 'fix-sha-456',
        prompt: 'Fix the bug',
        testFiles: ['tests/spec.js', 'test_x.py'],
      };
      saveTask(repoDir, task);
      const loaded = loadTasks(repoDir);
      expect(loaded).toHaveLength(1);
      expect(loaded[0]).toEqual(task);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('should return [] when the tasks directory does not exist', () => {
    const emptyDir = tmpDir();
    try {
      const loaded = loadTasks(emptyDir);
      expect(loaded).toEqual([]);
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it('should sort tasks by id', () => {
    const repoDir = tmpDir();
    try {
      const taskB: Task = {
        id: 'b-task',
        baseCommit: 'base',
        fixCommit: 'fix',
        prompt: 'B',
        testFiles: [],
      };
      const taskA: Task = {
        id: 'a-task',
        baseCommit: 'base',
        fixCommit: 'fix',
        prompt: 'A',
        testFiles: [],
      };
      const taskC: Task = {
        id: 'c-task',
        baseCommit: 'base',
        fixCommit: 'fix',
        prompt: 'C',
        testFiles: [],
      };
      saveTask(repoDir, taskB);
      saveTask(repoDir, taskA);
      saveTask(repoDir, taskC);
      const loaded = loadTasks(repoDir);
      expect(loaded.map((t) => t.id)).toEqual(['a-task', 'b-task', 'c-task']);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
