import { spawnSync } from 'child_process';

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function run(
  cmd: string,
  args: string[],
  opts: { cwd: string; timeoutMs?: number; env?: NodeJS.ProcessEnv; input?: string },
): ExecResult {
  const result = spawnSync(cmd, args, {
    cwd: opts.cwd,
    timeout: opts.timeoutMs,
    env: opts.env,
    input: opts.input,
    encoding: 'utf8',
  });

  if (result.error || result.signal) {
    const err = result.error as { code?: string } | undefined;
    const timedOut =
      err?.code === 'ETIMEDOUT' ||
      (!!opts.timeoutMs && result.signal === 'SIGTERM');
    return { code: -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '', timedOut };
  }

  return { code: result.status ?? 0, stdout: result.stdout ?? '', stderr: result.stderr ?? '', timedOut: false };
}

export function runShell(
  command: string,
  opts: { cwd: string; timeoutMs?: number; env?: NodeJS.ProcessEnv; input?: string },
): ExecResult {
  return run('sh', ['-c', command], opts);
}
