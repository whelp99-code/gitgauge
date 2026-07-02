import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { appendResult, loadResults } from '../src/results.js';
import type { RunResult } from '../src/results.js';

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'gitgauge-results-'));
}

describe('appendResult / loadResults', () => {
  it('should roundtrip multiple RunResult objects in order', () => {
    const repoDir = tmpDir();
    try {
      const r1: RunResult = {
        runId: 'run-1',
        taskId: 'task-a',
        configName: 'agent-a',
        status: 'resolved',
        wallTimeMs: 1234,
        costUsd: 0.05,
        tokens: 500,
        diffFiles: 2,
        diffInsertions: 30,
        diffDeletions: 10,
        regressed: null,
      };
      const r2: RunResult = {
        runId: 'run-1',
        taskId: 'task-b',
        configName: 'agent-b',
        status: 'unresolved',
        wallTimeMs: 5678,
        costUsd: null,
        tokens: null,
        diffFiles: 1,
        diffInsertions: 5,
        diffDeletions: 0,
        regressed: null,
        error: 'something went wrong',
      };

      appendResult(repoDir, r1);
      appendResult(repoDir, r2);

      const loaded = loadResults(repoDir);
      expect(loaded).toHaveLength(2);
      expect(loaded[0]).toEqual(r1);
      expect(loaded[1]).toEqual(r2);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('should return [] when .gitgauge/results.jsonl does not exist', () => {
    const repoDir = tmpDir();
    try {
      const loaded = loadResults(repoDir);
      expect(loaded).toEqual([]);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });

  it('should default regressed to null when loading old-format lines without the field', () => {
    const repoDir = tmpDir();
    try {
      const oldLine = JSON.stringify({
        runId: 'old-run',
        taskId: 'old-task',
        configName: 'old-agent',
        status: 'resolved',
        wallTimeMs: 999,
        costUsd: null,
        tokens: null,
        diffFiles: 0,
        diffInsertions: 0,
        diffDeletions: 0,
        // regressed key is intentionally missing — simulates a line written before this field existed
      });
      const { mkdirSync, writeFileSync } = require('fs');
      const { join } = require('path');
      mkdirSync(join(repoDir, '.gitgauge'), { recursive: true });
      writeFileSync(join(repoDir, '.gitgauge', 'results.jsonl'), oldLine + '\n', 'utf8');

      const loaded = loadResults(repoDir);
      expect(loaded).toHaveLength(1);
      expect(loaded[0].regressed).toBeNull();
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
