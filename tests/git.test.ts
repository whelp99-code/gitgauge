import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import {
  listCommits,
  changedFiles,
  showFileAt,
  parentSha,
  addWorktree,
  removeWorktree,
  diffStat,
} from '../src/git.js';
import { makeFixtureRepo, Fixture } from './helpers/fixtureRepo.js';

let fixture: Fixture;

beforeAll(() => {
  fixture = makeFixtureRepo();
});

afterAll(() => {
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe('listCommits', () => {
  it('should return all 3 commits in newest-first order with correct subjects', () => {
    const commits = listCommits(fixture.dir, 10);
    expect(commits).toHaveLength(3);
    expect(commits[0].subject).toBe('docs: update readme');
    expect(commits[1].subject).toBe('fix: add() subtracts instead of adding');
    expect(commits[2].subject).toBe('initial work');
    expect(commits[0].sha).toBe(fixture.docsSha);
    expect(commits[1].sha).toBe(fixture.fixSha);
    expect(commits[2].sha).toBe(fixture.initialSha);
  });
});

describe('changedFiles', () => {
  it('should return exactly app.js and tests/spec.js for fixSha', () => {
    const files = changedFiles(fixture.dir, fixture.fixSha);
    expect(files).toHaveLength(2);
    expect(files).toContain('app.js');
    expect(files).toContain('tests/spec.js');
  });
});

describe('showFileAt', () => {
  it('should return different content for app.js at initialSha vs fixSha', () => {
    const initial = showFileAt(fixture.dir, fixture.initialSha, 'app.js');
    const fix = showFileAt(fixture.dir, fixture.fixSha, 'app.js');
    expect(initial).not.toBeNull();
    expect(fix).not.toBeNull();
    expect(initial).not.toBe(fix);
    expect(initial).toContain('a - b');
    expect(fix).toContain('a + b');
  });

  it('should return null for a file that does not exist at a commit', () => {
    const result = showFileAt(fixture.dir, fixture.initialSha, 'README.md');
    expect(result).toBeNull();
  });
});

describe('parentSha', () => {
  it('should return null for the root commit', () => {
    expect(parentSha(fixture.dir, fixture.initialSha)).toBeNull();
  });

  it('should return initialSha for fixSha', () => {
    expect(parentSha(fixture.dir, fixture.fixSha)).toBe(fixture.initialSha);
  });
});

describe('worktree add/remove', () => {
  it('should add and remove a worktree roundtrip', () => {
    const worktreeDir = addWorktree(fixture.dir, fixture.initialSha);
    try {
      // Verify the worktree has the buggy app.js
      const appContent = readFileSync(join(worktreeDir, 'app.js'), 'utf8');
      expect(appContent).toContain('a - b');
    } finally {
      removeWorktree(fixture.dir, worktreeDir);
      // After removal, the directory should be gone or no longer valid
      expect(existsSync(worktreeDir)).toBe(false);
    }
  });
});

describe('diffStat', () => {
  it('should count an edit and a new untracked file', () => {
    const worktreeDir = addWorktree(fixture.dir, fixture.initialSha);
    try {
      // Edit an existing tracked file
      writeFileSync(join(worktreeDir, 'app.js'), 'module.exports = { add: (a, b) => a + b };\n', 'utf8');
      // Add a new untracked file
      writeFileSync(join(worktreeDir, 'newfile.txt'), 'new content\n', 'utf8');

      const stat = diffStat(worktreeDir);
      // diff --shortstat should report 2 files changed (the edit + the new file via intent-to-add)
      expect(stat.files).toBe(2);
      expect(stat.insertions).toBeGreaterThan(0);
    } finally {
      removeWorktree(fixture.dir, worktreeDir);
    }
  });
});
