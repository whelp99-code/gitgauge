import type { GaugeConfig } from './config.js';
import type { Task } from './tasks.js';
import { addWorktree, removeWorktree } from './git.js';
import { linkIntoWorktree } from './linkdeps.js';
import { scoreWorktree } from './score.js';
import { appendResult, type RunResult } from './results.js';
import { runShell } from './exec.js';
import type { AgentConfig, Adapter, AdapterError } from './adapters/types.js';

export function runTask(
  repoDir: string,
  cfg: GaugeConfig,
  task: Task,
  agent: AgentConfig,
  adapterMap: Record<string, Adapter>,
  runId: string,
): RunResult {
  const worktreeDir = addWorktree(repoDir, task.baseCommit);
  linkIntoWorktree(repoDir, worktreeDir, cfg.worktree.link);
  try {
    // Setup step
    if (cfg.setupCommand) {
      const setupStart = Date.now();
      const setupResult = runShell(cfg.setupCommand, { cwd: worktreeDir, timeoutMs: cfg.timeouts.setup });
      if (setupResult.timedOut) {
        return {
          runId,
          taskId: task.id,
          configName: agent.name,
          status: 'error',
          wallTimeMs: Date.now() - setupStart,
          costUsd: null,
          tokens: null,
          diffFiles: 0,
          diffInsertions: 0,
          diffDeletions: 0,
          regressed: null,
          error: `setup command timed out after ${cfg.timeouts.setup}ms`,
        };
      }
      if (setupResult.code !== 0) {
        return {
          runId,
          taskId: task.id,
          configName: agent.name,
          status: 'error',
          wallTimeMs: Date.now() - setupStart,
          costUsd: null,
          tokens: null,
          diffFiles: 0,
          diffInsertions: 0,
          diffDeletions: 0,
          regressed: null,
          error: `setup command failed with exit code ${setupResult.code}: ${setupResult.stderr.slice(-200)}`,
        };
      }
    }

    // Look up adapter
    const adapter = adapterMap[agent.adapter];
    if (!adapter) {
      throw new Error(`Unknown adapter: ${agent.adapter}`);
    }

    // Adapter run
    const start = Date.now();
    let outcome;
    try {
      outcome = adapter.run({
        worktreeDir,
        prompt: task.prompt,
        config: agent,
        timeoutMs: cfg.timeouts.adapter,
      });
    } catch (err) {
      const wallTimeMs = Date.now() - start;
      return {
        runId,
        taskId: task.id,
        configName: agent.name,
        status: 'error',
        wallTimeMs,
        costUsd: null,
        tokens: null,
        diffFiles: 0,
        diffInsertions: 0,
        diffDeletions: 0,
        regressed: null,
        error: (err as Error).message,
      };
    }

    const wallTimeMs = Date.now() - start;

    // Score the result
    let score;
    try {
      score = scoreWorktree(repoDir, worktreeDir, cfg, task);
    } catch (err) {
      const wallTimeMs = Date.now() - start;
      return {
        runId,
        taskId: task.id,
        configName: agent.name,
        status: 'error',
        wallTimeMs,
        costUsd: outcome.costUsd,
        tokens: outcome.tokens,
        diffFiles: 0,
        diffInsertions: 0,
        diffDeletions: 0,
        regressed: null,
        error: (err as Error).message,
      };
    }

    return {
      runId,
      taskId: task.id,
      configName: agent.name,
      status: score.resolved ? 'resolved' : 'unresolved',
      wallTimeMs,
      costUsd: outcome.costUsd,
      tokens: outcome.tokens,
      diffFiles: score.diff.files,
      diffInsertions: score.diff.insertions,
      diffDeletions: score.diff.deletions,
      regressed: score.regressed,
      ...(score.regressionOutput !== undefined ? { regressionOutput: score.regressionOutput } : {}),
    };
  } finally {
    removeWorktree(repoDir, worktreeDir);
  }
}

export function runAll(
  repoDir: string,
  cfg: GaugeConfig,
  tasks: Task[],
  agents: AgentConfig[],
  adapterMap: Record<string, Adapter>,
  runId: string,
  onResult?: (r: RunResult) => void,
  onStart?: (task: Task, agent: AgentConfig) => void,
): RunResult[] {
  const results: RunResult[] = [];
  for (const agent of agents) {
    for (const task of tasks) {
      onStart?.(task, agent);
      const result = runTask(repoDir, cfg, task, agent, adapterMap, runId);
      appendResult(repoDir, result);
      onResult?.(result);
      results.push(result);
    }
  }
  return results;
}
