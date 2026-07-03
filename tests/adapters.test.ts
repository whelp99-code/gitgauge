import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { writeFileSync } from 'fs';
import { loadAgentConfig, AdapterError } from '../src/adapters/types.js';
import { scriptAdapter } from '../src/adapters/script.js';
import { buildClaudeArgs, parseClaudeJson } from '../src/adapters/claudeCode.js';

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), 'gitgauge-adapters-'));
}

describe('loadAgentConfig', () => {
  it('should load a valid script agent config', () => {
    const dir = tmpDir();
    try {
      const file = join(dir, 'agent.yaml');
      writeFileSync(file, 'name: my-agent\nadapter: script\ncommand: echo hello\n', 'utf8');
      const cfg = loadAgentConfig(file);
      expect(cfg.name).toBe('my-agent');
      expect(cfg.adapter).toBe('script');
      expect(cfg.command).toBe('echo hello');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should throw when script adapter has no command', () => {
    const dir = tmpDir();
    try {
      const file = join(dir, 'agent.yaml');
      writeFileSync(file, 'name: bad-agent\nadapter: script\n', 'utf8');
      expect(() => loadAgentConfig(file)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should throw when adapter enum value is invalid', () => {
    const dir = tmpDir();
    try {
      const file = join(dir, 'agent.yaml');
      writeFileSync(file, 'name: bad-agent\nadapter: invalid-adapter\ncommand: echo\n', 'utf8');
      expect(() => loadAgentConfig(file)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should throw a readable error for missing file', () => {
    const dir = tmpDir();
    try {
      expect(() => loadAgentConfig(join(dir, 'nonexistent.yaml'))).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('scriptAdapter', () => {
  it('should write GITGAUGE_PROMPT to a file via command', () => {
    const dir = tmpDir();
    try {
      const prompt = 'hello from script adapter test';
      const result = scriptAdapter.run({
        worktreeDir: dir,
        prompt,
        config: { name: 'test-script', adapter: 'script', command: `node -e "require('fs').writeFileSync('marker.txt', process.env.GITGAUGE_PROMPT)"` },
        timeoutMs: 5000,
      });
      expect(result.costUsd).toBeNull();
      expect(result.tokens).toBeNull();
      const written = readFileSync(join(dir, 'marker.txt'), 'utf8');
      expect(written).toBe(prompt);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('should throw AdapterError when the command exits with non-zero code', () => {
    const dir = tmpDir();
    try {
      expect(() =>
        scriptAdapter.run({
          worktreeDir: dir,
          prompt: 'test',
          config: { name: 'failing-script', adapter: 'script', command: 'node -e "process.exit(2)"' },
          timeoutMs: 5000,
        }),
      ).toThrow(AdapterError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('buildClaudeArgs', () => {
  it('should return base args with no model and no extra args', () => {
    const args = buildClaudeArgs(
      { name: 'test', adapter: 'claude-code' },
      'do something',
    );
    expect(args).toEqual([
      '-p', 'do something',
      '--output-format', 'json',
      '--permission-mode', 'acceptEdits',
    ]);
  });

  it('should include --model flag when model is set, then extra args', () => {
    const args = buildClaudeArgs(
      { name: 'test', adapter: 'claude-code', model: 'claude-sonnet-4-20250514', args: ['--verbose', '--timeout', '60000'] },
      'do something',
    );
    expect(args).toEqual([
      '-p', 'do something',
      '--output-format', 'json',
      '--permission-mode', 'acceptEdits',
      '--model', 'claude-sonnet-4-20250514',
      '--verbose', '--timeout', '60000',
    ]);
  });
});

describe('parseClaudeJson', () => {
  it('should parse a valid JSON with cost and usage', () => {
    const json = JSON.stringify({
      total_cost_usd: 0.042,
      usage: { input_tokens: 100, output_tokens: 200 },
    });
    const result = parseClaudeJson(json);
    expect(result.costUsd).toBeCloseTo(0.042);
    expect(result.tokens).toBe(300);
  });

  it('should include cache_creation_input_tokens and cache_read_input_tokens in token sum', () => {
    const json = JSON.stringify({
      total_cost_usd: 1.17,
      usage: { input_tokens: 100, output_tokens: 200, cache_creation_input_tokens: 50, cache_read_input_tokens: 30 },
    });
    const result = parseClaudeJson(json);
    expect(result.costUsd).toBeCloseTo(1.17);
    expect(result.tokens).toBe(380); // 100 + 200 + 50 + 30
  });

  it('should parse cost but return null tokens when usage is missing', () => {
    const json = JSON.stringify({ total_cost_usd: 0.01 });
    const result = parseClaudeJson(json);
    expect(result.costUsd).toBeCloseTo(0.01);
    expect(result.tokens).toBeNull();
  });

  it('should return both null for garbage non-JSON input', () => {
    const result = parseClaudeJson('not json at all');
    expect(result.costUsd).toBeNull();
    expect(result.tokens).toBeNull();
  });
});
