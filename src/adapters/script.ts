import { runShell } from '../exec.js';
import type { Adapter, AdapterInput, AdapterOutcome } from './types.js';
import { AdapterError } from './types.js';

export const scriptAdapter: Adapter = {
  run(input: AdapterInput): AdapterOutcome {
    const result = runShell(input.config.command!, {
      cwd: input.worktreeDir,
      timeoutMs: input.timeoutMs,
      env: { ...process.env, AGENTGAUGE_PROMPT: input.prompt },
    });
    if (result.timedOut || result.code !== 0) {
      const stderrTail = result.stderr.slice(-200);
      throw new AdapterError(
        `script adapter exited with code ${result.code}${result.timedOut ? ' (timed out)' : ''}: ${stderrTail}`,
      );
    }
    return { costUsd: null, tokens: null };
  },
};
