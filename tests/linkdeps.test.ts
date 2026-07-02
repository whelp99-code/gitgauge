import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  lstatSync,
  readFileSync,
  rmSync,
} from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { linkIntoWorktree } from '../src/linkdeps.js';
import { verifyCandidate } from '../src/mine/verify.js';
import { runTask } from '../src/runner.js';
import { scriptAdapter } from '../src/adapters/script.js';
import type { GaugeConfig } from '../src/config.js';
import type { Candidate } from '../src/mine/heuristics.js';
import type { Task } from '../src/tasks.js';
import type { AgentConfig } from '../src/adapters/types.js';
import { run, runShell } from '../src/exec.js';

// ---------------------------------------------------------------------------
// Part A: Unit tests for linkIntoWorktree (plain tmp dirs, no git)
// ---------------------------------------------------------------------------

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'linkdeps-unit-'));
}

describe('linkIntoWorktree', () => {
  it('links an existing source directory and returns it', () => {
    const repoDir = tmpDir();
    const worktreeDir = tmpDir();
    try {
      // Create source dir with a file
      mkdirSync(join(repoDir, 'node_modules'), { recursive: true });
      writeFileSync(join(repoDir, 'node_modules', 'depmod.js'), 'module.exports = 42;\n', 'utf8');

      const linked = linkIntoWorktree(repoDir, worktreeDir, ['node_modules']);
      expect(linked).toEqual(['node_modules']);

      const dest = join(worktreeDir, 'node_modules');
      expect(existsSync(dest)).toBe(true);
      expect(lstatSync(dest).isSymbolicLink()).toBe(true);

      // Content is accessible through the symlink
      const content = readFileSync(join(dest, 'depmod.js'), 'utf8');
      expect(content).toBe('module.exports = 42;\n');
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
      rmSync(worktreeDir, { recursive: true, force: true });
    }
  });

  it('skips a missing source entry', () => {
    const repoDir = tmpDir();
    const worktreeDir = tmpDir();
    try {
      // node_modules does NOT exist in repoDir
      const linked = linkIntoWorktree(repoDir, worktreeDir, ['node_modules']);
      expect(linked).toEqual([]);
      expect(existsSync(join(worktreeDir, 'node_modules'))).toBe(false);
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
      rmSync(worktreeDir, { recursive: true, force: true });
    }
  });

  it('does not overwrite an existing dest entry', () => {
    const repoDir = tmpDir();
    const worktreeDir = tmpDir();
    try {
      // Source exists
      mkdirSync(join(repoDir, 'node_modules'), { recursive: true });
      writeFileSync(join(repoDir, 'node_modules', 'depmod.js'), 'module.exports = 42;\n', 'utf8');

      // Dest already exists (a real dir with a marker)
      mkdirSync(join(worktreeDir, 'node_modules'), { recursive: true });
      writeFileSync(join(worktreeDir, 'node_modules', 'marker.txt'), 'original\n', 'utf8');

      const linked = linkIntoWorktree(repoDir, worktreeDir, ['node_modules']);
      expect(linked).toEqual([]);

      // Dest should still be a real directory, not a symlink
      expect(lstatSync(join(worktreeDir, 'node_modules')).isSymbolicLink()).toBe(false);
      // The marker file should be untouched
      expect(readFileSync(join(worktreeDir, 'node_modules', 'marker.txt'), 'utf8')).toBe('original\n');
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
      rmSync(worktreeDir, { recursive: true, force: true });
    }
  });

  it('links a nested entry whose parent dir is missing in the worktree', () => {
    const repoDir = tmpDir();
    const worktreeDir = tmpDir();
    try {
      mkdirSync(join(repoDir, 'web', 'node_modules'), { recursive: true });
      writeFileSync(join(repoDir, 'web', 'node_modules', 'depmod.js'), 'module.exports = 42;\n', 'utf8');

      const linked = linkIntoWorktree(repoDir, worktreeDir, ['web/node_modules']);
      expect(linked).toEqual(['web/node_modules']);

      const dest = join(worktreeDir, 'web', 'node_modules');
      expect(lstatSync(dest).isSymbolicLink()).toBe(true);
      expect(readFileSync(join(dest, 'depmod.js'), 'utf8')).toBe('module.exports = 42;\n');
    } finally {
      rmSync(repoDir, { recursive: true, force: true });
      rmSync(worktreeDir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Part B: Integration test with a git fixture that requires depmod
// ---------------------------------------------------------------------------

interface DepmodFixture {
  dir: string;
  initialSha: string;
  fixSha: string;
}

function makeDepmodFixture(): DepmodFixture {
  const dir = mkdtempSync(join(tmpdir(), 'gitgauge-depmod-fixture-'));

  function git(...args: string[]): void {
    const result = run('git', args, { cwd: dir });
    if (result.code !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
    }
  }

  function write(relPath: string, content: string): void {
    const fp = join(dir, relPath);
    const parent = fp.substring(0, fp.lastIndexOf('/'));
    if (parent !== fp) {
      mkdirSync(parent, { recursive: true });
    }
    writeFileSync(fp, content, 'utf8');
  }

  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');

  // .gitignore to keep node_modules out of git
  write('.gitignore', 'node_modules/\n');

  // Commit 1: "initial work"
  // check.js requires 'depmod' which only exists as an untracked directory
  write(
    'check.js',
    `require('depmod');\nrequire('./tests/spec.js')();\n`,
  );
  mkdirSync(join(dir, 'tests'), { recursive: true });
  write(
    'tests/spec.js',
    `module.exports = function () {\n  const app = require('../app.js');\n  if (typeof app.add !== 'function') { process.exit(1); }\n};\n`,
  );
  write('app.js', `module.exports = { add: (a, b) => a - b };\n`);
  write('gitgauge.yaml', `testCommand: node check.js\n`);
  git('add', '-A');
  git('commit', '-m', 'initial work');

  const initialResult = run('git', ['rev-parse', 'HEAD'], { cwd: dir });
  const initialSha = initialResult.stdout.trim();

  // Commit 2: "fix: add() subtracts instead of adding"
  write('app.js', `module.exports = { add: (a, b) => a + b };\n`);
  write(
    'tests/spec.js',
    `module.exports = function () {\n  const app = require('../app.js');\n  if (typeof app.add !== 'function') { process.exit(1); }\n  if (app.add(1, 2) !== 3) { console.error('add broken'); process.exit(1); }\n};\n`,
  );
  git('add', '-A');
  git('commit', '-m', 'fix: add() subtracts instead of adding');

  const fixResult = run('git', ['rev-parse', 'HEAD'], { cwd: dir });
  const fixSha = fixResult.stdout.trim();

  // Now create the untracked node_modules/depmod directory on disk
  mkdirSync(join(dir, 'node_modules', 'depmod'), { recursive: true });
  writeFileSync(
    join(dir, 'node_modules', 'depmod', 'package.json'),
    JSON.stringify({ name: 'depmod', main: 'index.js' }) + '\n',
    'utf8',
  );
  writeFileSync(
    join(dir, 'node_modules', 'depmod', 'index.js'),
    'module.exports = {};\n',
    'utf8',
  );

  return { dir, initialSha, fixSha };
}

describe('linkIntoWorktree integration (git fixture with depmod)', () => {
  let fixture: DepmodFixture;
  const candidate: Candidate = {
    sha: '' as unknown as string, // filled in beforeAll
    subject: 'fix: add() subtracts instead of adding',
    body: '',
    testFiles: ['tests/spec.js'],
    sourceFiles: ['app.js'],
  };
  const task: Task = {
    id: 'depmod-task',
    baseCommit: '' as unknown as string, // filled in beforeAll
    fixCommit: '' as unknown as string, // filled in beforeAll
    prompt: 'Fix the bug',
    testFiles: ['tests/spec.js'],
  };

  beforeAll(() => {
    fixture = makeDepmodFixture();
    candidate.sha = fixture.fixSha;
    task.baseCommit = fixture.initialSha;
    task.fixCommit = fixture.fixSha;
  });

  afterAll(() => {
    if (fixture) {
      rmSync(fixture.dir, { recursive: true, force: true });
    }
  });

  it('fails verification when node_modules is not linked (depmod unresolvable)', () => {
    const cfg: GaugeConfig = {
      testCommand: 'node check.js',
      mine: { last: 200 },
      timeouts: { test: 300_000, setup: 600_000, adapter: 900_000 },
      worktree: { link: [] },
    };
    const result = verifyCandidate(fixture.dir, cfg, candidate);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('tests fail at fix commit');
  });

  it('passes verification when node_modules is linked into the worktree', () => {
    const cfg: GaugeConfig = {
      testCommand: 'node check.js',
      mine: { last: 200 },
      timeouts: { test: 300_000, setup: 600_000, adapter: 900_000 },
      worktree: { link: ['node_modules'] },
    };
    const result = verifyCandidate(fixture.dir, cfg, candidate);
    expect(result.ok).toBe(true);
  });

  it('runTask with linked node_modules resolves and reports correct diffFiles', () => {
    const cfg: GaugeConfig = {
      testCommand: 'node check.js',
      mine: { last: 200 },
      timeouts: { test: 300_000, setup: 600_000, adapter: 900_000 },
      worktree: { link: ['node_modules'] },
    };
    const agent: AgentConfig = {
      name: 'fix-agent',
      adapter: 'script',
      command:
        'node -e "require(\'fs\').writeFileSync(\'app.js\', \'module.exports = { add: (a, b) => a + b };\\n\')"',
    };
    const adapterMap = { script: scriptAdapter };
    const result = runTask(fixture.dir, cfg, task, agent, adapterMap, 'run-depmod-link');
    expect(result.status).toBe('resolved');
    expect(result.diffFiles).toBe(1);
  });
});
