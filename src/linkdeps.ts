import { existsSync, symlinkSync } from 'fs';
import { join, resolve } from 'path';

export function linkIntoWorktree(
  repoDir: string,
  worktreeDir: string,
  entries: string[],
): string[] {
  const linked: string[] = [];
  for (const entry of entries) {
    const source = join(repoDir, entry);
    const dest = join(worktreeDir, entry);
    if (existsSync(source) && !existsSync(dest)) {
      symlinkSync(resolve(source), dest);
      linked.push(entry);
    }
  }
  return linked;
}
