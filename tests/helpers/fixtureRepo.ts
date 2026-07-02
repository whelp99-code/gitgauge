import { mkdtempSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { runShell, run } from '../../src/exec.js';

export interface Fixture {
  dir: string;
  initialSha: string;
  fixSha: string;
  docsSha: string;
}

function git(repoDir: string, ...args: string[]): void {
  const result = run('git', args, { cwd: repoDir });
  if (result.code !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
}

function write(dir: string, file: string, content: string): void {
  const fp = join(dir, file);
  const parent = fp.substring(0, fp.lastIndexOf('/'));
  if (parent !== fp) {
    mkdirSync(parent, { recursive: true });
  }
  writeFileSync(fp, content, 'utf8');
}

export function makeFixtureRepo(): Fixture {
  const dir = mkdtempSync(join(tmpdir(), 'agentgauge-fixture-'));
  git(dir, 'init', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');

  // Commit 1: "initial work"
  write(dir, 'check.js', `require('./tests/spec.js')();\n`);
  mkdirSync(join(dir, 'tests'), { recursive: true });
  write(
    dir,
    'tests/spec.js',
    `module.exports = function () {\n  const app = require('../app.js');\n  if (typeof app.add !== 'function') { process.exit(1); }\n};\n`,
  );
  write(dir, 'app.js', `module.exports = { add: (a, b) => a - b };\n`);
  write(dir, 'agentgauge.yaml', `testCommand: node check.js\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'initial work');

  const initialResult = run('git', ['rev-parse', 'HEAD'], { cwd: dir });
  const initialSha = initialResult.stdout.trim();

  // Commit 2: "fix: add() subtracts instead of adding"
  write(dir, 'app.js', `module.exports = { add: (a, b) => a + b };\n`);
  write(
    dir,
    'tests/spec.js',
    `module.exports = function () {\n  const app = require('../app.js');\n  if (typeof app.add !== 'function') { process.exit(1); }\n  if (app.add(1, 2) !== 3) { console.error('add broken'); process.exit(1); }\n};\n`,
  );
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'fix: add() subtracts instead of adding');

  const fixResult = run('git', ['rev-parse', 'HEAD'], { cwd: dir });
  const fixSha = fixResult.stdout.trim();

  // Commit 3: "docs: update readme"
  write(dir, 'README.md', `# Test Fixture\n\nA fixture repo for agentgauge tests.\n`);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-m', 'docs: update readme');

  const docsResult = run('git', ['rev-parse', 'HEAD'], { cwd: dir });
  const docsSha = docsResult.stdout.trim();

  return { dir, initialSha, fixSha, docsSha };
}
