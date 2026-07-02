import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { appendResult, loadResults } from '../src/results.js';
import type { RunResult } from '../src/results.js';

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'agentgauge-results-'));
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

  it('should return [] when .agentgauge/results.jsonl does not exist', () => {
    const repoDir = tmpDir();
    try {
      const loaded = loadResults(repoDir);
      expect(loaded).toEqual([]);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
    }
  });
});
