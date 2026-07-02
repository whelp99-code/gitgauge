import { rmSync } from 'fs';
import { join } from 'path';
import type { GaugeConfig } from './config.js';
import type { Task } from './tasks.js';
import { diffStat, modifiedOrDeletedFiles, addedFiles } from './git.js';
import { overlayFilesFromCommit } from './overlay.js';
import { runShell, run } from './exec.js';
import { isTestFile, isTestInfraFile } from './mine/heuristics.js';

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

  // 2a. Anti-tamper: restore modified/deleted test AND infra files to their committed state
  // Only Modified or Deleted files are included — brand-new files added by the agent have nothing at HEAD to restore to
  const changedFiles = modifiedOrDeletedFiles(worktreeDir);
  const tamperedFiles = changedFiles.filter((f) => isTestFile(f) || isTestInfraFile(f));
  if (tamperedFiles.length > 0) {
    const res = run('git', ['checkout', 'HEAD', '--', ...tamperedFiles], { cwd: worktreeDir });
    if (res.code !== 0) {
      throw new Error(`failed to restore tampered test files: ${res.stderr.slice(-200)}`);
    }
  }

  // 2b. Remove any brand-new test-infra files the agent planted (plain new test files are left alone)
  const plantedInfraFiles = addedFiles(worktreeDir).filter(isTestInfraFile);
  for (const f of plantedInfraFiles) {
    rmSync(join(worktreeDir, f), { force: true });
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
