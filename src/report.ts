import type { RunResult } from './results.js';

export interface SummaryRow {
  config: string;
  total: number;
  resolved: number;
  errors: number;
  avgCostUsd: number | null;
  avgWallTimeMs: number;
  avgDiffLines: number;
}

export function summarize(results: RunResult[]): SummaryRow[] {
  const groups = new Map<string, RunResult[]>();
  const order: string[] = [];

  for (const r of results) {
    if (!groups.has(r.configName)) {
      groups.set(r.configName, []);
      order.push(r.configName);
    }
    groups.get(r.configName)!.push(r);
  }

  const rows: SummaryRow[] = [];
  for (const configName of order) {
    const group = groups.get(configName)!;
    const total = group.length;
    const resolved = group.filter((r) => r.status === 'resolved').length;
    const errors = group.filter((r) => r.status === 'error').length;

    const nonNullCosts = group
      .map((r) => r.costUsd)
      .filter((c): c is number => c !== null);
    const avgCostUsd = nonNullCosts.length > 0
      ? nonNullCosts.reduce((a, b) => a + b, 0) / nonNullCosts.length
      : null;

    const avgWallTimeMs =
      group.reduce((sum, r) => sum + r.wallTimeMs, 0) / total;

    const avgDiffLines =
      group.reduce((sum, r) => sum + r.diffInsertions + r.diffDeletions, 0) / total;

    rows.push({
      config: configName,
      total,
      resolved,
      errors,
      avgCostUsd,
      avgWallTimeMs,
      avgDiffLines,
    });
  }

  return rows;
}

export function renderTable(rows: SummaryRow[]): string {
  const header = 'CONFIG   RESOLVED ERRORS AVG COST AVG TIME AVG DIFF';

  const lines = [header];
  for (const row of rows) {
    const costStr =
      row.avgCostUsd !== null ? `$${row.avgCostUsd.toFixed(2)}` : '-';
    const resolvedStr = `${row.resolved}/${row.total}`;
    const timeStr = `${Math.round(row.avgWallTimeMs)}ms`;

    // Format avgDiffLines: show integer or 1 decimal
    const diffStr =
      row.avgDiffLines === Math.floor(row.avgDiffLines)
        ? `${row.avgDiffLines}`
        : `${row.avgDiffLines.toFixed(1)}`;

    // Pad config name to 8 chars, then fixed-width columns
    const configPadded = row.config.padEnd(8);
    lines.push(
      `${configPadded} ${resolvedStr.padStart(5)} ${String(row.errors).padStart(4)} ${costStr.padStart(7)} ${timeStr.padStart(8)} ${diffStr.padStart(7)}`,
    );
  }

  return lines.join('\n');
}
