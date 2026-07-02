import type { GaugeConfig } from '../config.js';
import type { Candidate } from './heuristics.js';
import { parentSha, addWorktree, removeWorktree } from '../git.js';
import { linkIntoWorktree } from '../linkdeps.js';
import { overlayFilesFromCommit } from '../overlay.js';
import { runShell } from '../exec.js';

export interface VerifyResult {
  ok: boolean;
  reason?: string;
  baseSuitePasses?: boolean;
}

export function verifyCandidate(
  repoDir: string,
  cfg: GaugeConfig,
  cand: Candidate,
): VerifyResult {
  const parent = parentSha(repoDir, cand.sha);
  if (parent === null) {
    return { ok: false, reason: 'root commit' };
  }

  const fixWt = addWorktree(repoDir, cand.sha);
  linkIntoWorktree(repoDir, fixWt, cfg.worktree.link);
  try {
    if (cfg.setupCommand) {
      const setupResult = runShell(cfg.setupCommand, { cwd: fixWt, timeoutMs: cfg.timeouts.setup });
      if (setupResult.code !== 0) {
        return { ok: false, reason: 'setup failed at fix commit' };
      }
    }
    const fixTestResult = runShell(cfg.testCommand, { cwd: fixWt, timeoutMs: cfg.timeouts.test });
    if (fixTestResult.code !== 0) {
      return { ok: false, reason: 'tests fail at fix commit' };
    }
  } finally {
    removeWorktree(repoDir, fixWt);
  }

  const baseWt = addWorktree(repoDir, parent);
  linkIntoWorktree(repoDir, baseWt, cfg.worktree.link);
  try {
    if (cfg.setupCommand) {
      const setupResult = runShell(cfg.setupCommand, { cwd: baseWt, timeoutMs: cfg.timeouts.setup });
      if (setupResult.code !== 0) {
        return { ok: false, reason: 'setup failed at base' };
      }
    }
    // Record whether the base commit's own test suite passes (without any overlay)
    const baseSuiteResult = runShell(cfg.testCommand, { cwd: baseWt, timeoutMs: cfg.timeouts.test });
    const baseSuitePasses = baseSuiteResult.code === 0;

    overlayFilesFromCommit(repoDir, baseWt, cand.sha, cand.testFiles);
    const baseTestResult = runShell(cfg.testCommand, { cwd: baseWt, timeoutMs: cfg.timeouts.test });
    if (baseTestResult.code === 0) {
      return { ok: false, reason: 'tests already pass at base' };
    }
    return { ok: true, baseSuitePasses };
  } finally {
    removeWorktree(repoDir, baseWt);
  }
}
