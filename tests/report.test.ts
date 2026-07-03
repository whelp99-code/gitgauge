import { describe, it, expect } from 'vitest';
import { summarize, renderTable } from '../src/report.js';
import type { SummaryRow } from '../src/report.js';
import type { RunResult } from '../src/results.js';

function baseResult(configName: string): RunResult {
  return {
    runId: 'test-run',
    taskId: 'task-1',
    configName,
    status: 'resolved' as const,
    wallTimeMs: 1000,
    costUsd: null,
    tokens: null,
    diffFiles: 1,
    diffInsertions: 10,
    diffDeletions: 2,
    regressed: null,
  };
}

describe('summarize', () => {
  it('should group by configName in first-seen order', () => {
    const results: RunResult[] = [
      { ...baseResult('alpha'), status: 'resolved', wallTimeMs: 100, costUsd: 0.10, diffInsertions: 5, diffDeletions: 1 },
      { ...baseResult('beta'), status: 'unresolved', wallTimeMs: 200, costUsd: null, diffInsertions: 3, diffDeletions: 0 },
      { ...baseResult('alpha'), status: 'resolved', wallTimeMs: 300, costUsd: 0.20, diffInsertions: 8, diffDeletions: 2 },
      { ...baseResult('beta'), status: 'error', wallTimeMs: 400, costUsd: 0.05, diffInsertions: 0, diffDeletions: 0 },
    ];

    const rows = summarize(results);
    expect(rows).toHaveLength(2);
    expect(rows[0].config).toBe('alpha');
    expect(rows[1].config).toBe('beta');

    // alpha: 2 total, 2 resolved, 0 errors
    expect(rows[0].total).toBe(2);
    expect(rows[0].resolved).toBe(2);
    expect(rows[0].errors).toBe(0);
    // avgCostUsd: (0.10 + 0.20) / 2 = 0.15
    expect(rows[0].avgCostUsd).toBeCloseTo(0.15);
    // avgWallTimeMs: (100 + 300) / 2 = 200
    expect(rows[0].avgWallTimeMs).toBe(200);
    // avgDiffLines: ((5+1) + (8+2)) / 2 = 8
    expect(rows[0].avgDiffLines).toBe(8);

    // beta: 2 total, 0 resolved, 1 error
    expect(rows[1].total).toBe(2);
    expect(rows[1].resolved).toBe(0);
    expect(rows[1].errors).toBe(1);
    // avgCostUsd: only 0.05 is non-null (1 non-null), so (0.05) / 1 = 0.05
    expect(rows[1].avgCostUsd).toBeCloseTo(0.05);
    // avgWallTimeMs: (200 + 400) / 2 = 300
    expect(rows[1].avgWallTimeMs).toBe(300);
    // avgDiffLines: ((3+0) + (0+0)) / 2 = 1.5
    expect(rows[1].avgDiffLines).toBe(1.5);
  });

  it('should return null avgCostUsd when all costs are null in a group', () => {
    const results: RunResult[] = [
      baseResult('free'),
      baseResult('free'),
    ];

    const rows = summarize(results);
    expect(rows).toHaveLength(1);
    expect(rows[0].avgCostUsd).toBeNull();
  });

  it('should preserve first-seen config order', () => {
    const results: RunResult[] = [
      { ...baseResult('gamma'), wallTimeMs: 500 },
      { ...baseResult('alpha'), wallTimeMs: 500 },
      { ...baseResult('beta'), wallTimeMs: 500 },
      { ...baseResult('alpha'), wallTimeMs: 500 },
    ];

    const rows = summarize(results);
    expect(rows.map((r) => r.config)).toEqual(['gamma', 'alpha', 'beta']);
  });
});

describe('renderTable', () => {
  it('should include header tokens and formatted rows', () => {
    const rows: SummaryRow[] = [
      { config: 'alpha', total: 2, resolved: 2, errors: 0, avgCostUsd: 0.15, avgWallTimeMs: 200, avgDiffLines: 8, regressions: 0, regressionsUnknown: false },
      { config: 'beta', total: 2, resolved: 1, errors: 1, avgCostUsd: null, avgWallTimeMs: 300, avgDiffLines: 1.5, regressions: 0, regressionsUnknown: true },
    ];

    const table = renderTable(rows);
    expect(table).toContain('CONFIG');
    expect(table).toContain('RESOLVED');
    expect(table).toContain('ERRORS');
    expect(table).toContain('REGRESS');
    expect(table).toContain('AVG COST');
    expect(table).toContain('AVG TIME');
    expect(table).toContain('AVG DIFF');

    // Check that rows show x/y format for resolved
    expect(table).toContain('2/2');
    expect(table).toContain('1/2');

    // Check formatted costs
    expect(table).toContain('$0.15');
    expect(table).toContain('-'); // null cost

    // Check regress column: alpha has known non-null with 0 regressions, beta is all-null
    expect(table).toContain('  0 ');
    expect(table).toContain('  - ');

    // Check that line splitting yields consistent alignment
    const lines = table.split('\n').filter(Boolean);
    expect(lines.length).toBe(3); // header + 2 data rows

    // Ensure header and data columns align (same start positions for each section)
    // This is a loose check — just ensure each row has the minimum number of space-delimited columns
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      expect(parts.length).toBeGreaterThanOrEqual(7);
    }
  });

  it('should dynamically size CONFIG column to fit long config names', () => {
    const rows: SummaryRow[] = [
      { config: 'alpha', total: 2, resolved: 2, errors: 0, avgCostUsd: 0.15, avgWallTimeMs: 200, avgDiffLines: 8, regressions: 0, regressionsUnknown: false },
      { config: 'a'.repeat(20), total: 3, resolved: 1, errors: 1, avgCostUsd: null, avgWallTimeMs: 300, avgDiffLines: 1.5, regressions: 0, regressionsUnknown: true },
    ];

    const table = renderTable(rows);
    const lines = table.split('\n').filter(Boolean);
    expect(lines.length).toBe(3); // header + 2 data rows

    // Find where RESOLVED column starts in the header
    const resolvedIndex = lines[0].indexOf('RESOLVED');
    expect(resolvedIndex).toBeGreaterThan(0);

    // Every data row's resolved field (5-char right-aligned block) starts at the same position
    for (let i = 1; i < lines.length; i++) {
      const resolvedField = lines[i].slice(resolvedIndex, resolvedIndex + 5);
      expect(resolvedField).toMatch(/\d+\/\d+/);
    }
  });

  it('should render REGRESS column with counts and dashes correctly', () => {
    // alpha: mixed regressed values (some true, some false, some null)
    // beta: all null
    const alphaResults: RunResult[] = [
      { ...baseResult('alpha'), regressed: true },
      { ...baseResult('alpha'), regressed: false },
      { ...baseResult('alpha'), regressed: null },
    ];
    const betaResults: RunResult[] = [
      { ...baseResult('beta'), regressed: null },
      { ...baseResult('beta'), regressed: null },
    ];

    const rows = summarize([...alphaResults, ...betaResults]);
    expect(rows).toHaveLength(2);

    const alphaRow = rows.find((r) => r.config === 'alpha')!;
    const betaRow = rows.find((r) => r.config === 'beta')!;

    expect(alphaRow.regressions).toBe(1); // exactly 1 true
    expect(alphaRow.regressionsUnknown).toBe(false);
    expect(betaRow.regressions).toBe(0); // none true (all null)
    expect(betaRow.regressionsUnknown).toBe(true);

    const table = renderTable(rows);
    expect(table).toContain('1'); // alpha's regress count
    expect(table).toContain('-'); // beta's regress shows dash
  });
});
