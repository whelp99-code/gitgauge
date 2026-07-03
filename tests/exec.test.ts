import { describe, it, expect } from 'vitest';
import { run, runShell } from '../src/exec.js';

describe('run', () => {
  it('should capture stdout from echo', () => {
    const result = run('echo', ['hello world'], { cwd: process.cwd() });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('hello world');
    expect(result.timedOut).toBe(false);
  });
});

describe('runShell', () => {
  it('should capture exit code 3', () => {
    const result = runShell('exit 3', { cwd: process.cwd() });
    expect(result.code).toBe(3);
    expect(result.timedOut).toBe(false);
  });

  it('should time out on long-running command', () => {
    const result = runShell('sleep 5', { cwd: process.cwd(), timeoutMs: 200 });
    expect(result.timedOut).toBe(true);
    expect(result.code).toBe(-1);
  });

  it('should pass environment variables to child process', () => {
    const result = runShell('echo $MY_VAR', {
      cwd: process.cwd(),
      env: { ...process.env, MY_VAR: 'xyz' },
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('xyz');
  });

  it('should NOT mark timedOut when process is killed by external signal with no timeoutMs', () => {
    const result = runShell('kill -TERM $$', { cwd: process.cwd() });
    expect(result.timedOut).toBe(false);
    expect(result.code).toBe(-1);
  });

  it('should NOT mark timedOut when timeoutMs is set but process exits before timeout', () => {
    const result = runShell('exit 0', { cwd: process.cwd(), timeoutMs: 5000 });
    expect(result.code).toBe(0);
    expect(result.timedOut).toBe(false);
  });
});

describe('run with input', () => {
  it('should pass stdin content to the child process', () => {
    const result = run('cat', [], { cwd: process.cwd(), input: 'hello' });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('hello');
    expect(result.timedOut).toBe(false);
  });
});
