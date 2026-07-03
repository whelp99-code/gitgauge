import { loadConfig } from '../config.js';
import { loadTasks } from '../tasks.js';
import { loadAgentConfig } from '../adapters/types.js';
import { adapters } from '../adapters/claudeCode.js';
import { runAll } from '../runner.js';
import type { RunResult } from '../results.js';

export function runCommand(
  repoDir: string,
  opts: { configs: string[]; task?: string },
  log: (s: string) => void,
): RunResult[] {
  const cfg = loadConfig(repoDir);
  let tasks = loadTasks(repoDir);

  if (opts.task) {
    tasks = tasks.filter((t) => t.id === opts.task);
    if (tasks.length === 0) {
      throw new Error(`Task ${opts.task} not found`);
    }
  }

  if (tasks.length === 0) {
    throw new Error('No tasks found. Run `gitgauge mine` first.');
  }

  const agents = opts.configs.map((file) => loadAgentConfig(file));
  const runId = new Date().toISOString();

  const results = runAll(repoDir, cfg, tasks, agents, adapters, runId, (r) => {
    log(`${r.configName}: ${r.status} (${r.wallTimeMs}ms)`);
  }, (task, agent) => {
    log(`Running ${task.id} x ${agent.name}...`);
  });

  return results;
}
