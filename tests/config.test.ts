import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { loadConfig, defaultConfigYaml, ConfigSchema } from '../src/config.js';

function tmpRepoDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'agentgauge-test-'));
  return dir;
}

function writeYaml(dir: string, content: string): void {
  writeFileSync(join(dir, 'agentgauge.yaml'), content, 'utf8');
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

  it('should throw an error containing "agentgauge.yaml" when file is missing', () => {
    const dir = tmpRepoDir();
    expect(() => loadConfig(dir)).toThrow(/agentgauge\.yaml/);
    rmSync(dir, { recursive: true });
  });

  it('should throw a zod validation error when testCommand is missing', () => {
    const dir = tmpRepoDir();
    writeYaml(dir, 'setupCommand: "echo hi"\n');
    expect(() => loadConfig(dir)).toThrow();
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
  });
});
