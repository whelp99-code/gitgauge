import { existsSync, mkdirSync, symlinkSync } from 'fs';
import { dirname, join, resolve } from 'path';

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
      // Linking is best-effort: a worktree must never leak because an entry cannot be linked.
      try {
        mkdirSync(dirname(dest), { recursive: true });
        symlinkSync(resolve(source), dest);
        linked.push(entry);
      } catch {
        continue;
      }
    }
  }
  return linked;
}
