import { describe, it, expect } from 'vitest';
import { isTestFile, classifyCommit, classifyPromptQuality, isTestInfraFile } from '../src/mine/heuristics.js';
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

describe('isTestInfraFile', () => {
  it.each([
    ['package.json', true],
    ['web/package.json', true],
    ['jest.config.mjs', true],
    ['vitest.config.ts', true],
    ['conftest.py', true],
    ['src/tsconfig.build.json', true],
    ['Makefile', true],
    ['.mocharc.yml', true],
    ['.mocharc', true],
    ['yarn.lock', true],
    ['pnpm-lock.yaml', true],
    ['requirements.txt', true],
    ['api/requirements.txt', true],
    ['Pipfile', true],
    ['Pipfile.lock', true],
    ['poetry.lock', true],
    ['uv.lock', true],
    ['app.js', false],
    ['tests/spec.js', false],
    ['config.ts', false],
    ['package.json.bak', false],
    ['makefile-notes.md', false],
  ])('should return %s for %s', (file, expected) => {
    expect(isTestInfraFile(file)).toBe(expected);
  });
});

describe('classifyCommit', () => {
  // --- existing tests ---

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

  it.each([
    ['feat(phase6): best verified result',
     'TSMOM passes DSR gate regression suite'],
    ['feat(data): paginated candle history',
     'also fixes KeyError in fetcher'],
    ['feat(phase6): ml predictive models',
     'uses logistic regression'],
    ['feat: walk-forward oos evaluation',
     '46 prior regression tests still pass'],
  ])('should return null for feat commit with fix keywords only in body — subject: "%s"', (subject, body) => {
    const c = commit('newt', subject, body);
    expect(classifyCommit(c, ['app.js', 'tests/spec.js'])).toBeNull();
  });

  it('should return a Candidate for "fix(phase4): prune rate window" with body=""', () => {
    const c = commit('fix01', 'fix(phase4): prune rate window', '');
    const result = classifyCommit(c, ['app.js', 'tests/spec.js']);
    expect(result).not.toBeNull();
    expect(result!.sha).toBe('fix01');
    expect(result!.testFiles).toEqual(['tests/spec.js']);
    expect(result!.sourceFiles).toEqual(['app.js']);
  });

  it('should return a Candidate for subject-only keywords (no CC prefix) — "Fix crash when config missing"', () => {
    const c = commit('fix02', 'Fix crash when config missing', '');
    const result = classifyCommit(c, ['app.js', 'tests/spec.js']);
    expect(result).not.toBeNull();
    expect(result!.sha).toBe('fix02');
    expect(result!.testFiles).toEqual(['tests/spec.js']);
    expect(result!.sourceFiles).toEqual(['app.js']);
  });

  it('should return a Candidate for "hotfix: rollback bad cache"', () => {
    const c = commit('fix03', 'hotfix: rollback bad cache', '');
    const result = classifyCommit(c, ['app.js', 'tests/spec.js']);
    expect(result).not.toBeNull();
    expect(result!.sha).toBe('fix03');
    expect(result!.testFiles).toEqual(['tests/spec.js']);
    expect(result!.sourceFiles).toEqual(['app.js']);
  });

  it('should return a Candidate for subject keyword match — "Update parser to handle errors gracefully"', () => {
    const c = commit('fix04', 'Update parser to handle errors gracefully', '');
    const result = classifyCommit(c, ['app.js', 'tests/spec.js']);
    expect(result).not.toBeNull();
    expect(result!.sha).toBe('fix04');
    expect(result!.testFiles).toEqual(['tests/spec.js']);
    expect(result!.sourceFiles).toEqual(['app.js']);
  });

  it('should return null for "docs: fix typo in readme" — docs type takes priority over fix keyword', () => {
    const c = commit('docs01', 'docs: fix typo in readme', '');
    expect(classifyCommit(c, ['app.js', 'tests/spec.js'])).toBeNull();
  });
});

describe('classifyPromptQuality', () => {
  it.each([
    ['empty body', '', 'title-only'],
    ['body shorter than 40 chars', 'a'.repeat(39), 'title-only'],
    ['body of exactly 40 chars', 'a'.repeat(40), 'rich'],
    ['body longer than 40 chars', 'a'.repeat(60), 'rich'],
    ['whitespace-only body (spaces)', '   ', 'title-only'],
    ['whitespace-only body (newlines)', '\n\n\n', 'title-only'],
    ['body that is only a Co-Authored-By trailer line', 'Co-Authored-By: Someone <someone@example.com>', 'title-only'],
    ['body with 39 real chars followed by Signed-off-by trailer', 'a'.repeat(39) + '\nSigned-off-by: dev@example.com', 'title-only'],
    ['body with 40+ real chars followed by a trailer line', 'a'.repeat(40) + '\nReviewed-by: reviewer@example.com', 'rich'],
  ])('should return %s for %s', (_label, body, expected) => {
    expect(classifyPromptQuality('subject', body)).toBe(expected);
  });
});
