import type { GaugeConfig } from './config.js';
import type { Task } from './tasks.js';
import { diffStat, modifiedOrDeletedFiles } from './git.js';
import { overlayFilesFromCommit } from './overlay.js';
import { runShell, run } from './exec.js';
import { isTestFile } from './mine/heuristics.js';

export interface Score {
  resolved: boolean;
  exitCode: number;
  diff: { files: number; insertions: number; deletions: number };
  regressed: boolean | null;
  regressionOutput?: string;
}

export function scoreWorktree(
  repoDir: string,
  worktreeDir: string,
  cfg: GaugeConfig,
  task: Task,
): Score {
  // 1. Capture the agent's own diff FIRST (before any overlays)
  const diff = diffStat(worktreeDir, cfg.worktree.link);

  // 2. Anti-tamper: restore any pre-existing test files the agent modified to their committed state
  // Only Modified or Deleted files are included — brand-new files added by the agent have nothing at HEAD to restore to
  const changedFiles = modifiedOrDeletedFiles(worktreeDir);
  const tamperedTestFiles = changedFiles.filter((f) => isTestFile(f));
  if (tamperedTestFiles.length > 0) {
    const res = run('git', ['checkout', 'HEAD', '--', ...tamperedTestFiles], { cwd: worktreeDir });
    if (res.code !== 0) {
      throw new Error(`failed to restore tampered test files: ${res.stderr.slice(-200)}`);
    }
  }

  // 3. Regression run: check if base suite still passes on agent's work
  let regressed: boolean | null = null;
  let regressionOutput: string | undefined;
  if (task.baseSuitePasses === true) {
    const regResult = runShell(cfg.testCommand, { cwd: worktreeDir, timeoutMs: cfg.timeouts.test });
    if (regResult.code !== 0) {
      regressed = true;
      regressionOutput = (regResult.stdout + regResult.stderr).slice(-400);
    } else {
      regressed = false;
    }
  }

  // 4. Overlay the task's test files from the fix commit
  overlayFilesFromCommit(repoDir, worktreeDir, task.fixCommit, task.testFiles);

  // 5. Run the test command
  const result = runShell(cfg.testCommand, { cwd: worktreeDir, timeoutMs: cfg.timeouts.test });

  return {
    resolved: result.code === 0,
    exitCode: result.code,
    diff,
    regressed,
    ...(regressionOutput !== undefined ? { regressionOutput } : {}),
  };
}
