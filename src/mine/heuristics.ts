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

export function isTestInfraFile(file: string): boolean {
  const segments = file.split('/');
  const basename = segments[segments.length - 1];

  const exactNames = [
    'package.json',
    'package-lock.json',
    'yarn.lock',
    'pnpm-lock.yaml',
    'bun.lockb',
    'requirements.txt',
    'Pipfile',
    'Pipfile.lock',
    'poetry.lock',
    'uv.lock',
    'pytest.ini',
    'conftest.py',
    'tox.ini',
    'setup.cfg',
    'pyproject.toml',
    'noxfile.py',
    'Makefile',
    'justfile',
    'go.mod',
    'go.sum',
  ];
  if (exactNames.includes(basename)) {
    return true;
  }

  const configPrefixes = [
    'jest.config.',
    'vitest.config.',
    'vitest.workspace.',
    'playwright.config.',
    'cypress.config.',
    'karma.conf.',
    'ava.config.',
  ];
  for (const prefix of configPrefixes) {
    if (basename.startsWith(prefix)) {
      return true;
    }
  }

  // .mocharc: bare name or .mocharc.* extension
  if (basename === '.mocharc' || basename.startsWith('.mocharc.')) {
    return true;
  }

  // tsconfig*.json
  if (basename.startsWith('tsconfig') && basename.endsWith('.json')) {
    return true;
  }

  return false;
}

export function classifyPromptQuality(_subject: string, body: string): 'rich' | 'title-only' {
  const trailerPattern = /^\s*(co-authored-by|signed-off-by|reviewed-by|acked-by|tested-by|reported-by|suggested-by|fixes|closes|refs?|see-also):\s/i;
  const cleaned = body.split('\n').filter((line) => !trailerPattern.test(line)).join('\n');
  return cleaned.trim().length >= 40 ? 'rich' : 'title-only';
}

export function classifyCommit(
  c: CommitInfo,
  files: string[],
): Candidate | null {
  const ccType = /^(\w+)(\([^)]*\))?!?:/.exec(c.subject);

  if (ccType) {
    const type = ccType[1].toLowerCase();
    if (type !== 'fix' && type !== 'bugfix' && type !== 'hotfix') {
      return null;
    }
  } else {
    const bugPattern = /\b(fix(es|ed)?|bug|errors?|crash|defect|regression)\b/i;
    const koPattern = /수정|오류|버그/;
    if (!bugPattern.test(c.subject) && !koPattern.test(c.subject)) {
      return null;
    }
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
