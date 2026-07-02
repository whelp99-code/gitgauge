import { writeFileSync, mkdirSync, existsSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { showFileAt } from './git.js';

export function overlayFilesFromCommit(
  repoDir: string,
  worktreeDir: string,
  sha: string,
  files: string[],
): void {
  for (const file of files) {
    const content = showFileAt(repoDir, sha, file);
    const targetPath = join(worktreeDir, file);
    if (content !== null) {
      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, content, 'utf8');
    } else {
      if (existsSync(targetPath)) {
        unlinkSync(targetPath);
      }
    }
  }
}
