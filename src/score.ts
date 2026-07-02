import type { GaugeConfig } from './config.js';
import type { Task } from './tasks.js';
import { diffStat } from './git.js';
import { overlayFilesFromCommit } from './overlay.js';
import { runShell } from './exec.js';

export interface Score {
  resolved: boolean;
  exitCode: number;
  diff: { files: number; insertions: number; deletions: number };
}

export function scoreWorktree(
  repoDir: string,
  worktreeDir: string,
  cfg: GaugeConfig,
  task: Task,
): Score {
  // 1. Capture the agent's own diff FIRST (before test file overlay)
  const diff = diffStat(worktreeDir, cfg.worktree.link);

  // 2. Overlay the task's test files from the fix commit
  overlayFilesFromCommit(repoDir, worktreeDir, task.fixCommit, task.testFiles);

  // 3. Run the test command
  const result = runShell(cfg.testCommand, { cwd: worktreeDir, timeoutMs: cfg.timeouts.test });

  return {
    resolved: result.code === 0,
    exitCode: result.code,
    diff,
  };
}
