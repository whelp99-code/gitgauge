import type { CommitInfo } from '../git.js';

export interface Candidate {
  sha: string;
  subject: string;
  body: string;
  testFiles: string[];
  sourceFiles: string[];
}

export function isTestFile(file: string): boolean {
  const segments = file.split('/');
  const basename = segments[segments.length - 1];

  const segmentMatch = segments.some(
    (s) => s === 'test' || s === 'tests' || s === 'specs' || s === '__tests__',
  );
  if (segmentMatch) {
    return true;
  }

  const nameExtMatch = /\.(test|spec)\.[cm]?[jt]sx?$/.test(basename);
  if (nameExtMatch) {
    return true;
  }

  const pyPrefix = /^test_.*\.py$/.test(basename);
  if (pyPrefix) {
    return true;
  }

  const pySuffix = /_test\.py$/.test(basename);
  if (pySuffix) {
    return true;
  }

  return false;
}

export function classifyCommit(
  c: CommitInfo,
  files: string[],
): Candidate | null {
  const text = c.subject + ' ' + c.body;
  const bugPattern = /\b(fix(es|ed)?|bug|error|crash|defect|regression)\b/i;
  const koPattern = /수정|오류|버그/;
  if (!bugPattern.test(text) && !koPattern.test(text)) {
    return null;
  }

  const testFiles: string[] = [];
  const sourceFiles: string[] = [];

  for (const f of files) {
    if (isTestFile(f)) {
      testFiles.push(f);
    } else if (!f.endsWith('.md')) {
      sourceFiles.push(f);
    }
  }

  if (testFiles.length === 0 || sourceFiles.length === 0) {
    return null;
  }

  return {
    sha: c.sha,
    subject: c.subject,
    body: c.body,
    testFiles,
    sourceFiles,
  };
}
