import { mkdtempSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { run, runShell } from './exec.js';

export interface CommitInfo {
  sha: string;
  subject: string;
  body: string;
}

const RS = '\x1e';
const US = '\x1f';

export function listCommits(repoDir: string, last: number): CommitInfo[] {
  const result = run('git', [
    'log',
    `-n ${last}`,
    `--format=%H${US}%s${US}%b${RS}`,
  ], { cwd: repoDir });

  if (!result.stdout.trim()) {
    return [];
  }

  const records = result.stdout.trim().split(RS).filter(Boolean);
  return records.map((record) => {
    const parts = record.split(US);
    // format: sha, subject, body (body may be empty)
    const sha = parts[0]?.trim() ?? '';
    const subject = parts[1]?.trim() ?? '';
    const body = parts.slice(2).join(US).trim();
    return { sha, subject, body };
  });
}

export function changedFiles(repoDir: string, sha: string): string[] {
  const result = run('git', [
    'diff-tree', '--no-commit-id', '--name-only', '-r', sha,
  ], { cwd: repoDir });

  if (!result.stdout.trim()) {
    return [];
  }
  return result.stdout.trim().split('\n');
}

export function showFileAt(
  repoDir: string,
  sha: string,
  file: string,
): string | null {
  const result = run('git', ['show', `${sha}:${file}`], { cwd: repoDir });
  if (result.code !== 0) {
    return null;
  }
  return result.stdout;
}

export function parentSha(repoDir: string, sha: string): string | null {
  const result = run('git', ['rev-parse', `${sha}^`], { cwd: repoDir });
  if (result.code !== 0) {
    return null;
  }
  return result.stdout.trim();
}

export function showCommitDiff(repoDir: string, sha: string, files: string[]): string {
  const result = run('git', ['show', sha, '--', ...files], { cwd: repoDir });
  return result.stdout;
}

export function addWorktree(repoDir: string, sha: string): string {
  const worktreeDir = mkdtempSync(join(tmpdir(), 'gitgauge-worktree-'));
  const result = run('git', [
    'worktree', 'add', '--detach', worktreeDir, sha,
  ], { cwd: repoDir });
  if (result.code !== 0) {
    throw new Error(
      `git worktree add failed: ${result.stderr}`,
    );
  }
  return worktreeDir;
}

export function removeWorktree(repoDir: string, dir: string): void {
  const result = run('git', ['worktree', 'remove', '--force', dir], {
    cwd: repoDir,
  });
  if (result.code !== 0) {
    // Fallback: force remove the directory and prune worktree list
    runShell(`rm -rf ${dir}`, { cwd: repoDir });
    run('git', ['worktree', 'prune'], { cwd: repoDir });
  }
}

export function modifiedOrDeletedFiles(worktreeDir: string): string[] {
  const result = run('git', ['diff', '--name-only', '--diff-filter=MD', 'HEAD'], { cwd: worktreeDir });
  if (!result.stdout.trim()) {
    return [];
  }
  return result.stdout.trim().split('\n');
}

export function addedFiles(worktreeDir: string): string[] {
  // Relies on diffStat's earlier `git add -A -N` call having already staged new files as intent-to-add
  // (otherwise untracked files don't show up in `git diff ... HEAD` at all)
  const result = run('git', ['diff', '--name-only', '--diff-filter=A', 'HEAD'], { cwd: worktreeDir });
  if (!result.stdout.trim()) {
    return [];
  }
  return result.stdout.trim().split('\n');
}

export function diffStat(
  worktreeDir: string,
  exclude: string[] = [],
): { files: number; insertions: number; deletions: number } {
  // Stage all changes including new untracked files (intent-to-add)
  const addArgs = exclude.length > 0
    ? ['add', '-A', '-N', '--', '.', ...exclude.map((e) => `:(exclude)${e}`)]
    : ['add', '-A', '-N'];
  run('git', addArgs, { cwd: worktreeDir });

  const diffArgs = exclude.length > 0
    ? ['diff', '--shortstat', 'HEAD', '--', '.', ...exclude.map((e) => `:(exclude)${e}`)]
    : ['diff', '--shortstat', 'HEAD'];
  const result = run('git', diffArgs, {
    cwd: worktreeDir,
  });

  const line = result.stdout.trim();
  if (!line) {
    return { files: 0, insertions: 0, deletions: 0 };
  }

  const filesMatch = line.match(/(\d+) file/);
  const insertionsMatch = line.match(/(\d+) insertion/);
  const deletionsMatch = line.match(/(\d+) deletion/);

  return {
    files: filesMatch ? parseInt(filesMatch[1], 10) : 0,
    insertions: insertionsMatch ? parseInt(insertionsMatch[1], 10) : 0,
    deletions: deletionsMatch ? parseInt(deletionsMatch[1], 10) : 0,
  };
}
