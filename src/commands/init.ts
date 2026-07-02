import { existsSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { defaultConfigYaml } from '../config.js';

export function initCommand(repoDir: string): string[] {
  const paths: string[] = [];

  // agentgauge.yaml
  const yamlPath = join(repoDir, 'agentgauge.yaml');
  if (!existsSync(yamlPath)) {
    writeFileSync(yamlPath, defaultConfigYaml(), 'utf8');
    paths.push(yamlPath);
  }

  // .agentgauge/.gitignore
  const gitignoreDir = join(repoDir, '.agentgauge');
  const gitignorePath = join(gitignoreDir, '.gitignore');
  if (!existsSync(gitignorePath)) {
    mkdirSync(gitignoreDir, { recursive: true });
    writeFileSync(gitignorePath, '*\n', 'utf8');
    paths.push(gitignorePath);
  }

  return paths;
}
