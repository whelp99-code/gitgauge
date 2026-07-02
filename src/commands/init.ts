import { existsSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { defaultConfigYaml } from '../config.js';

export function initCommand(repoDir: string): string[] {
  const paths: string[] = [];

  // gitgauge.yaml
  const yamlPath = join(repoDir, 'gitgauge.yaml');
  if (!existsSync(yamlPath)) {
    writeFileSync(yamlPath, defaultConfigYaml(), 'utf8');
    paths.push(yamlPath);
  }

  // .gitgauge/.gitignore
  const gitignoreDir = join(repoDir, '.gitgauge');
  const gitignorePath = join(gitignoreDir, '.gitignore');
  if (!existsSync(gitignorePath)) {
    mkdirSync(gitignoreDir, { recursive: true });
    writeFileSync(gitignorePath, '*\n', 'utf8');
    paths.push(gitignorePath);
  }

  return paths;
}
