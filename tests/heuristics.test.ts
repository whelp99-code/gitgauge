import { describe, it, expect } from 'vitest';
import { isTestFile, classifyCommit } from '../src/mine/heuristics.js';
import type { CommitInfo } from '../src/git.js';

function commit(sha: string, subject: string, body = ''): CommitInfo {
  return { sha, subject, body };
}

describe('isTestFile', () => {
  it.each([
    ['tests/spec.js', true],
    ['src/foo.test.ts', true],
    ['test_x.py', true],
    ['foo_test.py', true],
    ['__tests__/bar.js', true],
    ['attest.js', false],
    ['contest.py', false],
    ['src/app.js', false],
    ['README.md', false],
  ])('should return %s for %s', (file, expected) => {
    expect(isTestFile(file)).toBe(expected);
  });
});

describe('classifyCommit', () => {
  it('should return a Candidate for a fix commit with test and source files', () => {
    const c = commit('abc123', 'fix: add() subtracts instead of adding', '');
    const result = classifyCommit(c, ['app.js', 'tests/spec.js']);
    expect(result).not.toBeNull();
    expect(result!.sha).toBe('abc123');
    expect(result!.testFiles).toEqual(['tests/spec.js']);
    expect(result!.sourceFiles).toEqual(['app.js']);
  });

  it('should return null for a docs commit', () => {
    const c = commit('def456', 'docs: update readme', '');
    const result = classifyCommit(c, ['README.md']);
    expect(result).toBeNull();
  });

  it('should return null for a fix message commit with only source files (no test files)', () => {
    const c = commit('ghi789', 'fix: something', '');
    const result = classifyCommit(c, ['app.js']);
    expect(result).toBeNull();
  });

  it('should return null for a fix message commit with only test files (no source files)', () => {
    const c = commit('jkl012', 'fix: something', '');
    const result = classifyCommit(c, ['tests/spec.js']);
    expect(result).toBeNull();
  });
});
