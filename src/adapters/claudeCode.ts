import { run } from '../exec.js';
import { scriptAdapter } from './script.js';
import type { Adapter, AdapterInput, AdapterOutcome, AgentConfig } from './types.js';
import { AdapterError } from './types.js';

export function buildClaudeArgs(config: AgentConfig, prompt: string): string[] {
  const args: string[] = [
    '-p', prompt,
    '--output-format', 'json',
    '--permission-mode', 'acceptEdits',
  ];
  if (config.model) {
    args.push('--model', config.model);
  }
  if (config.args) {
    args.push(...config.args);
  }
  return args;
}

export function parseClaudeJson(stdout: string): AdapterOutcome {
  try {
    const parsed = JSON.parse(stdout);
    const costUsd: number | null = parsed.total_cost_usd ?? null;
    let tokens: number | null = null;
    if (
      parsed.usage != null &&
      typeof parsed.usage.input_tokens === 'number' &&
      typeof parsed.usage.output_tokens === 'number'
    ) {
      tokens = parsed.usage.input_tokens + parsed.usage.output_tokens;
    }
    return { costUsd, tokens };
  } catch {
    return { costUsd: null, tokens: null };
  }
}

export const claudeCodeAdapter: Adapter = {
  run(input: AdapterInput): AdapterOutcome {
    const args = buildClaudeArgs(input.config, input.prompt);
    const result = run('claude', args, {
      cwd: input.worktreeDir,
      timeoutMs: input.timeoutMs,
    });
    if (result.timedOut || result.code !== 0) {
      const stderrTail = result.stderr.slice(-200);
      throw new AdapterError(
        `claude-code adapter exited with code ${result.code}${result.timedOut ? ' (timed out)' : ''}: ${stderrTail}`,
      );
    }
    return parseClaudeJson(result.stdout);
  },
};

export const adapters: Record<string, Adapter> = {
  'claude-code': claudeCodeAdapter,
  script: scriptAdapter,
};
