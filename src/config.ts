import { z } from 'zod';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parse as parseYaml } from 'yaml';

export const ConfigSchema = z.object({
  testCommand: z.string().min(1),
  setupCommand: z.string().optional(),
  mine: z
    .object({
      last: z.number().optional().default(200),
    })
    .optional()
    .default({ last: 200 }),
  timeouts: z
    .object({
      test: z.number().int().positive().default(300_000),
      setup: z.number().int().positive().default(600_000),
      adapter: z.number().int().positive().default(900_000),
    })
    .optional()
    .default({ test: 300_000, setup: 600_000, adapter: 900_000 }),
  worktree: z
    .object({ link: z.array(z.string()).default([]) })
    .optional()
    .default({ link: [] }),
});

export interface GaugeConfig {
  testCommand: string;
  setupCommand?: string;
  mine: { last: number };
  timeouts: { test: number; setup: number; adapter: number };
  worktree: { link: string[] };
}

export function loadConfig(repoDir: string): GaugeConfig {
  const filePath = join(repoDir, 'gitgauge.yaml');
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    throw new Error(
      `gitgauge.yaml not found at ${filePath}. Run 'gitgauge init' to create one.`,
    );
  }

  const parsed = parseYaml(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('gitgauge.yaml must contain a YAML object');
  }

  const result = ConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `gitgauge.yaml validation error: ${result.error.message}`,
    );
  }

  return result.data as GaugeConfig;
}

export function defaultConfigYaml(): string {
  return `# gitgauge configuration
# Fields:
#   testCommand: (required) Shell command to run tests, e.g. "npm test"
#   setupCommand: (optional) Shell command to run before the test command, e.g. "npm install"
#   mine:
#     last: (optional, default 200) Number of recent commits to scan for fix candidates
#   timeouts:
#     test: (optional, default 300000) Timeout in ms for the test command
#     setup: (optional, default 600000) Timeout in ms for the setup command
#     adapter: (optional, default 900000) Timeout in ms for the adapter run
#   worktree:
#     link: (optional, default []) Directories to symlink into throwaway worktrees

testCommand: ""
# setupCommand: ""
# mine:
#   last: 200
# timeouts:
#   test: 300000
#   setup: 600000
#   adapter: 900000
# worktree:
#   link:
#     - node_modules
#     - .venv
`;
}
