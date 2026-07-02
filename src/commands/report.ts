import { loadResults } from '../results.js';
import { summarize, renderTable } from '../report.js';

export function reportCommand(
  repoDir: string,
  opts: { all?: boolean },
): string {
  const all = loadResults(repoDir);
  if (all.length === 0) {
    return 'No results found.';
  }

  let subset = all;
  if (!opts.all) {
    const latestRunId = all[all.length - 1].runId;
    subset = all.filter((r) => r.runId === latestRunId);
  }

  const rows = summarize(subset);
  return renderTable(rows);
}
