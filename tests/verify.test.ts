import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, rmSync } from 'fs';
import { runShell } from '../src/exec.js';
import { makeFixtureRepo, Fixture } from './helpers/fixtureRepo.js';
import { verifyCandidate } from '../src/mine/verify.js';
import type { GaugeConfig } from '../src/config.js';
import type { Candidate } from '../src/mine/heuristics.js';

let fixture: Fixture;
const cfg: GaugeConfig = { testCommand: 'node check.js', mine: { last: 200 }, timeouts: { test: 300_000, setup: 600_000, adapter: 900_000 }, worktree: { link: [] } };

beforeAll(() => {
  fixture = makeFixtureRepo();
});

afterAll(() => {
  rmSync(fixture.dir, { recursive: true, force: true });
});

describe('verifyCandidate', () => {
  it('should return ok=true for a valid fix candidate', () => {
    const candidate: Candidate = {
      sha: fixture.fixSha,
      subject: 'fix: add() subtracts instead of adding',
      body: '',
      testFiles: ['tests/spec.js'],
      sourceFiles: ['app.js'],
    };
    const result = verifyCandidate(fixture.dir, cfg, candidate);
    expect(result.ok).toBe(true);
    expect(result.baseSuitePasses).toBe(true);
  });

  it('should reject when tests already pass at base (no overlay needed)', () => {
    const candidate: Candidate = {
      sha: fixture.fixSha,
      subject: 'fix: add() subtracts instead of adding',
      body: '',
      testFiles: [],
      sourceFiles: ['app.js'],
    };
    const result = verifyCandidate(fixture.dir, cfg, candidate);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('tests already pass at base');
  });

  it('should reject root commits (no parent)', () => {
    const candidate: Candidate = {
      sha: fixture.initialSha,
      subject: 'initial work',
      body: '',
      testFiles: ['tests/spec.js'],
      sourceFiles: ['app.js'],
    };
    const result = verifyCandidate(fixture.dir, cfg, candidate);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('root commit');
  });

  it('should not leave leftover worktrees after a successful verification', () => {
    const candidate: Candidate = {
      sha: fixture.fixSha,
      subject: 'fix: add() subtracts instead of adding',
      body: '',
      testFiles: ['tests/spec.js'],
      sourceFiles: ['app.js'],
    };
    verifyCandidate(fixture.dir, cfg, candidate);
    const wtResult = runShell('git worktree list', { cwd: fixture.dir });
    // The fixture dir itself is always listed as the main worktree
    const lines = wtResult.stdout.trim().split('\n').filter(Boolean);
    expect(lines.length).toBe(1);
  });
});
