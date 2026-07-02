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
});

export interface GaugeConfig {
  testCommand: string;
  setupCommand?: string;
  mine: { last: number };
}

export function loadConfig(repoDir: string): GaugeConfig {
  const filePath = join(repoDir, 'agentgauge.yaml');
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    throw new Error(
      `agentgauge.yaml not found at ${filePath}. Run 'agentgauge init' to create one.`,
    );
  }

  const parsed = parseYaml(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('agentgauge.yaml must contain a YAML object');
  }

  const result = ConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `agentgauge.yaml validation error: ${result.error.message}`,
    );
  }

  return result.data as GaugeConfig;
}

export function defaultConfigYaml(): string {
  return `# agentgauge configuration
# Fields:
#   testCommand: (required) Shell command to run tests, e.g. "npm test"
#   setupCommand: (optional) Shell command to run before the test command, e.g. "npm install"
#   mine:
#     last: (optional, default 200) Number of recent commits to scan for fix candidates

testCommand: ""
# setupCommand: ""
# mine:
#   last: 200
`;
}
