import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { loadConfig, defaultConfigYaml, ConfigSchema } from '../src/config.js';

function tmpRepoDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gitgauge-test-'));
  return dir;
}

function writeYaml(dir: string, content: string): void {
  writeFileSync(join(dir, 'gitgauge.yaml'), content, 'utf8');
}

describe('ConfigSchema', () => {
  it('should be a zod schema', () => {
    expect(ConfigSchema).toBeDefined();
    const result = ConfigSchema.safeParse({ testCommand: 'npm test' });
    expect(result.success).toBe(true);
  });
});

describe('loadConfig', () => {
  it('should load a valid yaml with testCommand and mine.last', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'testCommand: "npm test"\nsetupCommand: "npm install"\nmine:\n  last: 50\n');
    const config = loadConfig(dir);
    expect(config.testCommand).toBe('npm test');
    expect(config.setupCommand).toBe('npm install');
    expect(config.mine.last).toBe(50);
    rmSync(dir, { recursive: true });
  });

  it('should apply default mine.last=200 when mine is missing', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'testCommand: "npm test"\n');
    const config = loadConfig(dir);
    expect(config.testCommand).toBe('npm test');
    expect(config.mine.last).toBe(200);
    rmSync(dir, { recursive: true });
  });

  it('should throw an error containing "gitgauge.yaml" when file is missing', () => {
    const dir = tmpRepoDir();
    expect(() => loadConfig(dir)).toThrow(/gitgauge\.yaml/);
    rmSync(dir, { recursive: true });
  });

  it('should throw a zod validation error when testCommand is missing', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'setupCommand: "echo hi"\n');
    expect(() => loadConfig(dir)).toThrow();
    rmSync(dir, { recursive: true });
  });

  it('timeouts: defaults to test=300000 setup=600000 adapter=900000 when key is missing', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'testCommand: "npm test"\n');
    const config = loadConfig(dir);
    expect(config.timeouts).toEqual({ test: 300_000, setup: 600_000, adapter: 900_000 });
    rmSync(dir, { recursive: true });
  });

  it('timeouts: partial override fills missing keys from defaults', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'testCommand: "npm test"\ntimeouts:\n  test: 1234\n');
    const config = loadConfig(dir);
    expect(config.timeouts.test).toBe(1234);
    expect(config.timeouts.setup).toBe(600_000);
    expect(config.timeouts.adapter).toBe(900_000);
    rmSync(dir, { recursive: true });
  });

  it('timeouts: explicit full override roundtrips exactly', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'testCommand: "npm test"\ntimeouts:\n  test: 1\n  setup: 2\n  adapter: 3\n');
    const config = loadConfig(dir);
    expect(config.timeouts).toEqual({ test: 1, setup: 2, adapter: 3 });
    rmSync(dir, { recursive: true });
  });
});

describe('worktree config', () => {
  it('defaults to { link: [] } when worktree key is missing from YAML', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'testCommand: "npm test"\n');
    const config = loadConfig(dir);
    expect(config.worktree).toEqual({ link: [] });
    rmSync(dir, { recursive: true });
  });

  it('roundtrips explicit worktree.link entries', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'testCommand: "npm test"\nworktree:\n  link:\n    - node_modules\n    - .venv\n');
    const config = loadConfig(dir);
    expect(config.worktree.link).toEqual(['node_modules', '.venv']);
    rmSync(dir, { recursive: true });
  });
});

describe('defaultConfigYaml', () => {
  it('should return a string containing key fields', () => {
    const yaml = defaultConfigYaml();
    expect(typeof yaml).toBe('string');
    expect(yaml).toContain('testCommand');
    expect(yaml).toContain('setupCommand');
    expect(yaml).toContain('mine');
    expect(yaml).toContain('timeouts');
    expect(yaml).toContain('worktree');
  });
});
