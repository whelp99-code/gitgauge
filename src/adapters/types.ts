import { readFileSync } from 'fs';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const AgentConfigSchema = z.object({
  name: z.string(),
  adapter: z.enum(['claude-code', 'script']),
  model: z.string().optional(),
  args: z.array(z.string()).optional(),
  command: z.string().optional(),
}).refine(
  (data) => data.adapter !== 'script' || (data.command != null && data.command.length > 0),
  { message: 'command is required for script adapter' },
);

export interface AgentConfig {
  name: string;
  adapter: 'claude-code' | 'script';
  model?: string;
  args?: string[];
  command?: string;
}

export interface AdapterOutcome {
  costUsd: number | null;
  tokens: number | null;
}

export interface AdapterInput {
  worktreeDir: string;
  prompt: string;
  config: AgentConfig;
  timeoutMs: number;
}

export interface Adapter {
  run(input: AdapterInput): AdapterOutcome;
}

export class AdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdapterError';
  }
}

export function loadAgentConfig(file: string): AgentConfig {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`Failed to read agent config at ${file}`);
  }

  const parsed = parseYaml(raw);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`agent config at ${file} must contain a YAML object`);
  }

  const result = AgentConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `agent config at ${file} validation error: ${result.error.message}`,
    );
  }

  return result.data as AgentConfig;
}
