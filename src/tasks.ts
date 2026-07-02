import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface Task {
  id: string;
  baseCommit: string;
  fixCommit: string;
  prompt: string;
  testFiles: string[];
  baseSuitePasses?: boolean;
  promptQuality?: 'rich' | 'title-only';
  originalPrompt?: string;
}

export function makeTaskId(sha: string, subject: string): string {
  const sha7 = sha.slice(0, 7);
  const slug = subject
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30)
    .replace(/-$/, '');
  return `${sha7}-${slug}`;
}

export function saveTask(repoDir: string, t: Task): string {
  const tasksDir = join(repoDir, '.gitgauge', 'tasks');
  mkdirSync(tasksDir, { recursive: true });
  const filePath = join(tasksDir, `${t.id}.yaml`);
  writeFileSync(filePath, stringifyYaml(t), 'utf8');
  return filePath;
}

export function loadTasks(repoDir: string): Task[] {
  const tasksDir = join(repoDir, '.gitgauge', 'tasks');
  if (!existsSync(tasksDir)) {
    return [];
  }

  const files = readdirSync(tasksDir).filter((f) => f.endsWith('.yaml'));
  const tasks: Task[] = [];

  for (const file of files) {
    const content = readFileSync(join(tasksDir, file), 'utf8');
    const parsed = parseYaml(content) as Task;
    tasks.push(parsed);
  }

  tasks.sort((a, b) => a.id.localeCompare(b.id));
  return tasks;
}
