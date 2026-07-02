import { mkdirSync, existsSync, readFileSync, appendFileSync } from 'fs';
import { join } from 'path';

export interface RunResult {
  runId: string;
  taskId: string;
  configName: string;
  status: 'resolved' | 'unresolved' | 'error';
  wallTimeMs: number;
  costUsd: number | null;
  tokens: number | null;
  diffFiles: number;
  diffInsertions: number;
  diffDeletions: number;
  regressed: boolean | null;
  error?: string;
  regressionOutput?: string;
}

export function appendResult(repoDir: string, r: RunResult): void {
  const resultsDir = join(repoDir, '.gitgauge');
  mkdirSync(resultsDir, { recursive: true });
  const filePath = join(resultsDir, 'results.jsonl');
  appendFileSync(filePath, JSON.stringify(r) + '\n', 'utf8');
}

export function loadResults(repoDir: string): RunResult[] {
  const filePath = join(repoDir, '.gitgauge', 'results.jsonl');
  if (!existsSync(filePath)) {
    return [];
  }
  const content = readFileSync(filePath, 'utf8');
  const lines = content.split('\n').filter((l) => l.trim().length > 0);
  return lines.map((line) => {
    const parsed = JSON.parse(line) as RunResult;
    return { ...parsed, regressed: parsed.regressed ?? null };
  });
}
